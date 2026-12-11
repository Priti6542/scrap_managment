import ApiInterceptor from "./interceptor.service";
import ServerUrl from "../constants/serverUrl.constant";

class ApiService {
  static axiosInstance = ApiInterceptor.init();

  // =========================================================
  // AUTH
  // =========================================================

  static login(data) {
    return this.axiosInstance.post(
      ServerUrl.API_LOGIN,
      data
    );
  }

  static signup(data) {
    return this.axiosInstance.post(
      ServerUrl.API_SIGNUP,
      data
    );
  }

  static logout() {
    return this.axiosInstance.post(
      ServerUrl.API_LOGOUT
    );
  }

  // Alias for backward compatibility
  static apiPost(url, data) {
    return this.post(url, data);
  }

  // =========================================================
  // SCRAP INVENTORY
  // =========================================================

  /**
   * Create Scrap
   * POST /api/scrap
   */
  static createScrap(data) {
    return this.axiosInstance.post(
      ServerUrl.API_CREATE_SCRAP,
      data
    );
  }

  /**
   * Get Scrap List
   * GET /api/scrap
   */
  static getScraps(params = {}) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_SCRAPS,
      {
        params,
      }
    );
  }

  /**
   * Get Scrap By ID
   * GET /api/scrap/:id
   */
  static getScrapById(id) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_SCRAP_BY_ID(id)
    );
  }

  /**
   * Update Scrap
   * PATCH /api/scrap/:id
   */
  static updateScrap(id, data) {
    return this.axiosInstance.patch(
      ServerUrl.API_UPDATE_SCRAP(id),
      data
    );
  }

  /**
   * Delete Scrap
   * DELETE /api/scrap/:id
   */
  static deleteScrap(id) {
    return this.axiosInstance.delete(
      ServerUrl.API_DELETE_SCRAP(id)
    );
  }

  /**
   * Category Management
   */
  static createCategory(data) {
    return this.axiosInstance.post(
      ServerUrl.API_CREATE_CATEGORY,
      data
    );
  }

  static updateCategory(id, data) {
    return this.axiosInstance.patch(
      ServerUrl.API_UPDATE_CATEGORY(id),
      data
    );
  }

  static deleteCategory(id) {
    return this.axiosInstance.delete(
      ServerUrl.API_DELETE_CATEGORY(id)
    );
  }


  // =========================================================
  // ADMIN MANAGEMENT
  // =========================================================

  /**
   * Get Industries List
   * GET /api/admin/industries
   */
  static getIndustries(params = {}) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_INDUSTRIES,
      { params }
    );
  }

  /**
   * Get Industry By ID
   * GET /api/admin/industries/:id
   */
  static getIndustryById(id) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_INDUSTRY_BY_ID(id)
    );
  }

  /**
   * Update Industry Status
   * PATCH /api/admin/industries/:id/status
   */
  static updateIndustryStatus(id, data) {
    return this.axiosInstance.patch(
      ServerUrl.API_UPDATE_INDUSTRY_STATUS(id),
      data
    );
  }

  /**
   * Get Dealers List
   * GET /api/admin/dealers
   */
  static getDealers(params = {}) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_DEALERS,
      { params }
    );
  }

  /**
   * Update Dealer Status
   * PATCH /api/admin/dealers/:id/status
   */
  static updateDealerStatus(id, data) {
    return this.axiosInstance.patch(
      ServerUrl.API_UPDATE_DEALER_STATUS(id),
      data
    );
  }

  // =========================================================
  // MARKETPLACE LISTINGS
  // =========================================================

  static getListings(params = {}) {
    return this.axiosInstance.get(ServerUrl.API_GET_LISTINGS, { params });
  }

  static getListingById(id) {
    return this.axiosInstance.get(ServerUrl.API_GET_LISTING_BY_ID(id));
  }

  static createListing(data) {
    return this.axiosInstance.post(ServerUrl.API_CREATE_LISTING, data);
  }

  // =========================================================
  // MARKETPLACE QUOTATIONS
  // =========================================================

  static getQuotations(params = {}) {
    return this.axiosInstance.get(ServerUrl.API_GET_QUOTATIONS, { params });
  }

  static getQuotationById(id) {
    return this.axiosInstance.get(ServerUrl.API_GET_QUOTATION_BY_ID(id));
  }

  static createQuotation(data) {
    return this.axiosInstance.post(ServerUrl.API_CREATE_QUOTATION, data);
  }

  static acceptQuotation(id) {
    return this.axiosInstance.patch(ServerUrl.API_ACCEPT_QUOTATION(id));
  }

  static rejectQuotation(id) {
    return this.axiosInstance.patch(ServerUrl.API_REJECT_QUOTATION(id));
  }

  static withdrawQuotation(id) {
    return this.axiosInstance.patch(ServerUrl.API_WITHDRAW_QUOTATION(id));
  }

  // =========================================================
  // MARKETPLACE AUCTIONS
  // =========================================================

  static getAuctions(params = {}) {
    return this.axiosInstance.get(ServerUrl.API_GET_AUCTIONS, { params });
  }

  static getAuctionById(id) {
    return this.axiosInstance.get(ServerUrl.API_GET_AUCTION_BY_ID(id));
  }

  static createAuction(data) {
    return this.axiosInstance.post(ServerUrl.API_CREATE_AUCTION, data);
  }

  static startAuction(id) {
    return this.axiosInstance.patch(ServerUrl.API_START_AUCTION(id));
  }

  static closeAuction(id) {
    return this.axiosInstance.patch(ServerUrl.API_CLOSE_AUCTION(id));
  }

  static cancelAuction(id) {
    return this.axiosInstance.patch(ServerUrl.API_CANCEL_AUCTION(id));
  }

  static placeBid(id, data) {
    return this.axiosInstance.post(ServerUrl.API_PLACE_BID(id), data);
  }

  static getMyBids(params = {}) {
    return this.axiosInstance.get(ServerUrl.API_GET_MY_BIDS, { params });
  }

  static getWonAuctions() {
    return this.axiosInstance.get(ServerUrl.API_GET_WON_AUCTIONS);
  }

  // =========================================================
  // MARKETPLACE TENDERS
  // =========================================================

  static getTenders(params = {}) {
    return this.axiosInstance.get(ServerUrl.API_GET_TENDERS, { params });
  }

  static getTenderById(id) {
    return this.axiosInstance.get(ServerUrl.API_GET_TENDER_BY_ID(id));
  }

  static createTender(data) {
    return this.axiosInstance.post(ServerUrl.API_CREATE_TENDER, data);
  }

  static publishTender(id) {
    return this.axiosInstance.patch(ServerUrl.API_PUBLISH_TENDER(id));
  }

  static startTender(id) {
    return this.axiosInstance.patch(ServerUrl.API_START_TENDER(id));
  }

  static closeTender(id) {
    return this.axiosInstance.patch(ServerUrl.API_CLOSE_TENDER(id));
  }

  static cancelTender(id) {
    return this.axiosInstance.patch(ServerUrl.API_CANCEL_TENDER(id));
  }

  static submitTenderOffer(id, data) {
    return this.axiosInstance.post(ServerUrl.API_SUBMIT_TENDER_OFFER(id), data);
  }

  static getMyTenderSubmissions() {
    return this.axiosInstance.get(ServerUrl.API_GET_MY_TENDER_SUBMISSIONS);
  }

  static evaluateTenderSubmission(id, submissionId, data) {
    return this.axiosInstance.patch(
      ServerUrl.API_EVALUATE_TENDER_SUBMISSION(id, submissionId),
      data
    );
  }

  static awardTender(id, data) {
    return this.axiosInstance.post(ServerUrl.API_AWARD_TENDER(id), data);
  }

  // =========================================================
  // ADMIN DASHBOARD
  // =========================================================

  static getAdminDashboard() {
    return this.axiosInstance.get(ServerUrl.API_ADMIN_DASHBOARD);
  }

  // =========================================================
  // IMPORT SALE & REPORTS
  // =========================================================


  static importSaleToInventory(saleId) {
    return this.axiosInstance.post(
      ServerUrl.API_IMPORT_SALE_TO_INVENTORY(saleId)
    );
  }

  static getIndustryReports() {
    return this.axiosInstance.get(ServerUrl.API_GET_INDUSTRY_REPORTS);
  }

  static getDealerReports() {
    return this.axiosInstance.get(ServerUrl.API_GET_DEALER_REPORTS);
  }

  static getBuyerReports() {
    return this.axiosInstance.get(ServerUrl.API_GET_BUYER_REPORTS);
  }

  static getAdminReports() {
    return this.axiosInstance.get(ServerUrl.API_GET_ADMIN_REPORTS);
  }

  // =========================================================
  // CATEGORY

  // =========================================================

  static getCategories(params = {}) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_CATEGORIES,
      {
        params,
      }
    );
  }

  static getCategoryById(id) {
    return this.axiosInstance.get(
      ServerUrl.API_GET_CATEGORY_BY_ID(id)
    );
  }

  // =========================================================
  // GENERIC METHODS
  // =========================================================

  static get(url, params = {}) {
    return this.axiosInstance.get(url, {
      params,
    });
  }

  static post(url, data) {
    return this.axiosInstance.post(
      url,
      data
    );
  }

  static put(url, data) {
    return this.axiosInstance.put(
      url,
      data
    );
  }

  static patch(url, data) {
    return this.axiosInstance.patch(
      url,
      data
    );
  }

  static delete(url) {
    return this.axiosInstance.delete(url);
  }
}

// Export convenience functions for backward compatibility
export const apiGet = (url, config = {}) => ApiService.get(url, config.params);
export const apiPost = (url, data) => ApiService.post(url, data);
export const apiPut = (url, data) => ApiService.put(url, data);
export const apiPatch = (url, data) => ApiService.patch(url, data);
export const apiDelete = (url) => ApiService.delete(url);

export default ApiService;