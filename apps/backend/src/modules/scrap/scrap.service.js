import prisma from '../../core/lib/prisma.js';
import { Prisma } from '@prisma/client';

const computeScrapStatus = (total, listed, available) => {
  if (available.equals(0) && listed.equals(0)) return 'SOLD_OUT';
  if (available.equals(0) && listed.greaterThan(0)) return 'FULLY_LISTED';
  if (listed.greaterThan(0)) return 'PARTIALLY_LISTED';
  return 'AVAILABLE';
};

/**
 * Atomically reconciles ScrapRecord quantities and status inside an active transaction when a Sale is finalized.
 */
export const reconcileScrapOnSale = async (tx, scrapId, listingQuantityKg, saleQuantityKg) => {
  const listingQty = new Prisma.Decimal(listingQuantityKg);
  const saleQty = new Prisma.Decimal(saleQuantityKg);

  if (saleQty.lessThanOrEqualTo(0) || listingQty.lessThanOrEqualTo(0)) {
    throw new Error('Sale and listing quantities must be greater than 0');
  }

  if (saleQty.greaterThan(listingQty)) {
    throw new Error('Sale quantity cannot exceed listing quantity');
  }

  const scrap = await tx.scrapRecord.findUnique({
    where: { id: scrapId },
    include: { owner: { select: { businessType: true } } }
  });

  if (!scrap) {
    throw notFoundError('Scrap record not found');
  }

  const total = new Prisma.Decimal(scrap.totalQuantityKg);
  const currentSold = new Prisma.Decimal(scrap.soldQuantityKg || 0);
  const currentListed = new Prisma.Decimal(scrap.listedQuantityKg || 0);

  const newSold = currentSold.add(saleQty);
  if (newSold.greaterThan(total)) {
    throw new Error('Sold quantity exceeds total scrap quantity');
  }

  const rawListed = currentListed.sub(listingQty);
  const newListed = rawListed.lessThan(0) ? new Prisma.Decimal(0) : rawListed;
  const newAvailable = total.sub(newListed).sub(newSold);

  if (newAvailable.lessThan(0)) {
    throw new Error('Insufficient available scrap quantity');
  }

  const newStatus = computeScrapStatus(total, newListed, newAvailable);

  const updatedScrap = await tx.scrapRecord.update({
    where: { id: scrap.id },
    data: {
      listedQuantityKg: newListed,
      soldQuantityKg: newSold,
      availableQuantityKg: newAvailable,
      status: newStatus
    }
  });

  return {
    updatedScrap,
    sellerType: scrap.owner?.businessType || null
  };
};

const notFoundError = (message = 'Scrap record not found') => {
  const error = new Error(message);
  error.statusCode = 404;
  return error;
};

const forbiddenError = (message = 'You do not have permission to access this scrap record') => {
  const error = new Error(message);
  error.statusCode = 403;
  return error;
};

const pickScrapFields = (data) => {
  const fields = {};

  if (data.categoryId !== undefined) fields.categoryId = data.categoryId;
  if (data.description !== undefined) fields.description = data.description;
  if (data.condition !== undefined) fields.condition = data.condition;
  if (data.locationLabel !== undefined) fields.locationLabel = data.locationLabel;
  if (data.totalQuantityKg !== undefined) fields.totalQuantityKg = data.totalQuantityKg;

  return fields;
};

export const createScrap = async (data, userId, organisationId) => {
  const fields = pickScrapFields(data);

  return await prisma.scrapRecord.create({
    data: {
      ...fields,
      ownerId: organisationId,
      createdByUserId: userId,
      availableQuantityKg: fields.totalQuantityKg,
      status: 'AVAILABLE'
    }
  });
};

export const getScraps = async (organisationId, options = {}) => {
  if (!organisationId) {
    throw forbiddenError();
  }

  const { page, limit } = options;
  const query = {
    where: { ownerId: organisationId },
    include: { category: true, images: true },
    orderBy: { createdAt: 'desc' },
  };

  if (page && limit) {
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    query.skip = (pageNum - 1) * limitNum;
    query.take = limitNum;
  }

  return await prisma.scrapRecord.findMany(query);
};


export const getScrapById = async (id, organisationId) => {
  if (!organisationId) {
    throw forbiddenError();
  }

  const scrap = await prisma.scrapRecord.findUnique({
    where: { id },
    include: { category: true, images: true }
  });

  if (!scrap) {
    throw notFoundError();
  }

  if (scrap.ownerId !== organisationId) {
    throw forbiddenError();
  }

  return scrap;
};

export const updateScrap = async (id, data, organisationId) => {
  // Verify ownership before updating
  const existing = await getScrapById(id, organisationId);
  if (!existing) {
    throw notFoundError();
  }

  const updateData = pickScrapFields(data);

  // Recalculate available quantity if totalQuantityKg is modified
  if (updateData.totalQuantityKg !== undefined) {
    const listed = Number(existing.listedQuantityKg || 0);
    const sold = Number(existing.soldQuantityKg || 0);
    const available = Number(updateData.totalQuantityKg) - listed - sold;

    if (available < 0) {
      throw new Error(
        `Total quantity cannot be less than the already listed and sold quantity (${listed + sold} kg)`
      );
    }

    updateData.availableQuantityKg = available;
  }

  const result = await prisma.scrapRecord.updateMany({
    where: { id, ownerId: organisationId },
    data: updateData
  });

  if (result.count === 0) {
    throw notFoundError();
  }

  return await prisma.scrapRecord.findUnique({
    where: { id },
    include: { category: true }
  });
};

export const deleteScrap = async (id, organisationId) => {
  // Verify existence and ownership before deleting
  await getScrapById(id, organisationId);

  const result = await prisma.scrapRecord.deleteMany({
    where: { id, ownerId: organisationId }
  });

  if (result.count === 0) {
    throw notFoundError();
  }
};

export const convertSaleToInventory = async (saleId, organisationId, userId) => {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: {
      listing: {
        include: {
          scrapRecord: true
        }
      }
    }
  });

  if (!sale) {
    const err = new Error('Sale record not found');
    err.statusCode = 404;
    throw err;
  }

  if (sale.buyerId !== organisationId) {
    const err = new Error('Unauthorized to convert this sale to inventory');
    err.statusCode = 403;
    throw err;
  }

  const existingInventory = await prisma.scrapRecord.findUnique({
    where: { sourceSaleId: saleId }
  });

  if (existingInventory) {
    return existingInventory;
  }

  const categoryId = sale.listing.scrapRecord.categoryId;
  const description = `Purchased via Sale #${sale.id.slice(0, 8)} - ${sale.listing.scrapRecord.description || 'Scrap Material'}`;
  const condition = sale.listing.scrapRecord.condition || 'USED';

  return await prisma.scrapRecord.create({
    data: {
      ownerId: organisationId,
      categoryId: categoryId,
      description: description,
      condition: condition,
      totalQuantityKg: sale.quantityKg,
      availableQuantityKg: sale.quantityKg,
      listedQuantityKg: 0,
      soldQuantityKg: 0,
      status: 'AVAILABLE',
      sourceSaleId: saleId,
      createdByUserId: userId
    },
    include: { category: true }
  });
};

