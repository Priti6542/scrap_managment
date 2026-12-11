import * as auctionService from './auction.service.js';

export const createAuction = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const auction = await auctionService.createAuction(req.body, organisationId);
    res.status(201).json({ success: true, data: auction });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const getAuctions = async (req, res) => {
  try {
    const mine = req.query.mine === 'true';
    if (mine && !req.user?.organisationId) {
      return res.status(403).json({ success: false, message: 'User must belong to an organisation' });
    }

    const filters = {
      status: req.query.status,
      listingId: req.query.listingId,
      mine,
      viewerOrganisationId: req.user?.organisationId,
      viewerRole: req.user?.role,
    };
    const auctions = await auctionService.getAuctions(filters);
    res.status(200).json({ success: true, data: auctions });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const getMyBids = async (req, res) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const bids = await auctionService.getMyBids(organisationId, {
      status: req.query.status,
    });
    res.status(200).json({ success: true, data: bids });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const getWonAuctions = async (req, res) => {
  try {
    const organisationId = req.user?.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const auctions = await auctionService.getWonAuctions(organisationId);
    res.status(200).json({ success: true, data: auctions });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const getAuctionById = async (req, res) => {
  try {
    const auction = await auctionService.getAuctionById(
      req.params.id,
      req.user?.organisationId,
      req.user?.role
    );
    res.status(200).json({ success: true, data: auction });
  } catch (error) {
    res.status(error.statusCode || 404).json({ success: false, message: error.message });
  }
};

export const startAuction = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const auction = await auctionService.startAuction(req.params.id, organisationId);
    res.status(200).json({ success: true, data: auction });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const closeAuction = async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    const organisationId = req.user.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const auction = await auctionService.closeAuction(req.params.id, organisationId, userId);
    res.status(200).json({ success: true, data: auction });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const cancelAuction = async (req, res) => {
  try {
    const organisationId = req.user.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const auction = await auctionService.cancelAuction(req.params.id, organisationId);
    res.status(200).json({ success: true, data: auction });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

export const placeBid = async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    const organisationId = req.user.organisationId;
    if (!organisationId) return res.status(403).json({ success: false, message: 'Forbidden' });

    const bid = await auctionService.placeBid(req.params.id, req.body, userId, organisationId);
    res.status(201).json({ success: true, data: bid, message: 'Bid placed successfully' });
  } catch (error) {
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};
