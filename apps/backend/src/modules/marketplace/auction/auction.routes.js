import express from 'express';
import * as auctionController from './auction.controller.js';
import {
  validateCreateAuction,
  validatePlaceBid,
  validateAuctionIdParam,
} from './auction.validation.js';
import requireAuth from '../../../core/middlewares/auth.middleware.js';
import { allowRoles } from '../../../core/middlewares/role.middleware.js';

const router = express.Router();

router.use(requireAuth);

// Scoped dealer/buyer routes must appear before /:id
router.get('/my-bids', allowRoles('BUYER', 'DEALER'), auctionController.getMyBids);
router.get('/won', allowRoles('BUYER', 'DEALER'), auctionController.getWonAuctions);

// Anyone authenticated can view marketplace auctions (service enforces DRAFT & privacy rules)
router.get('/', auctionController.getAuctions);
router.get('/:id', validateAuctionIdParam, auctionController.getAuctionById);

// Only INDUSTRY (or admins) can create and manage auctions
router.post('/', allowRoles('INDUSTRY', 'SUPER_ADMIN'), validateCreateAuction, auctionController.createAuction);
router.patch('/:id/start', allowRoles('INDUSTRY', 'SUPER_ADMIN'), validateAuctionIdParam, auctionController.startAuction);
router.patch('/:id/close', allowRoles('INDUSTRY', 'SUPER_ADMIN'), validateAuctionIdParam, auctionController.closeAuction);
router.patch('/:id/cancel', allowRoles('INDUSTRY', 'SUPER_ADMIN'), validateAuctionIdParam, auctionController.cancelAuction);

// Only BUYER and DEALER can place bids
router.post('/:id/bid', allowRoles('BUYER', 'DEALER'), validateAuctionIdParam, validatePlaceBid, auctionController.placeBid);

export default router;
