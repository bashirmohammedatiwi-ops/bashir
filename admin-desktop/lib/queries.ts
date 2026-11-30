import { api } from "./api";
import { unwrapPaginated } from "./paginated";
import { uploadMediaFile } from "./uploadMedia";

export const queries = {
  dashboard: () => api.get("/reports/dashboard").then((r) => r.data?.data ?? r.data),
  products: (params?: any) =>
    api
      .get("/products", { params: { status: "all", lite: 1, ...params } })
      .then((r) => unwrapPaginated(r.data)),
  product: (id: string) => api.get(`/products/${id}`).then((r) => r.data?.data ?? r.data),
  productBarcodeCheck: (barcode: string) =>
    api
      .get("/products/barcode-check", { params: { barcode } })
      .then((r) => r.data?.data ?? r.data),
  productsWithoutImagesCount: () =>
    api.get("/products/without-images/count").then((r) => r.data?.data ?? r.data),
  productsPosStats: () =>
    api.get("/products/pos-stats").then((r) => r.data?.data ?? r.data),
  categories: () =>
    api.get("/categories", { params: { all: 1, minimal: 1 } }).then((r) => r.data?.data ?? r.data),
  categoriesFull: () =>
    api.get("/categories", { params: { all: 1 } }).then((r) => r.data?.data ?? r.data),
  subcategories: (params?: { parentId?: string; search?: string }) =>
    api
      .get("/subcategories", { params: { all: 1, ...params } })
      .then((r) => r.data?.data ?? r.data),
  tertiarySections: (params?: { parentId?: string; search?: string }) =>
    api
      .get("/tertiary-sections", { params: { all: 1, ...params } })
      .then((r) => r.data?.data ?? r.data),
  brands: (params?: {
    activeOnly?: boolean;
    categoryId?: string;
    subcategoryId?: string;
    tertiaryCategoryId?: string;
  }) =>
    api
      .get("/brands", {
        params: {
          all: 1,
          ...(params?.activeOnly ? { activeOnly: 1 } : {}),
          ...(params?.categoryId ? { categoryId: params.categoryId } : {}),
          ...(params?.subcategoryId ? { subcategoryId: params.subcategoryId } : {}),
          ...(params?.tertiaryCategoryId ? { tertiaryCategoryId: params.tertiaryCategoryId } : {}),
        },
      })
      .then((r) => r.data?.data ?? r.data),
  orders: (params?: any) =>
    api.get("/orders", { params: { preview: 1, ...params } }).then((r) => r.data),
  order: (id: string) => api.get(`/orders/${id}`).then((r) => r.data?.data ?? r.data),
  banners: () => api.get("/banners").then((r) => r.data?.data ?? r.data),
  packages: () =>
    api.get("/packages", { params: { all: 1, lite: 1 } }).then((r) => r.data?.data ?? r.data),
  coupons: () => api.get("/coupons").then((r) => r.data?.data ?? r.data),
  productOffers: () => api.get("/admin/product-offers").then((r) => r.data?.data ?? r.data),
  productOffer: (id: string) => api.get(`/admin/product-offers/${id}`).then((r) => r.data?.data ?? r.data),
  offerProductSearch: (q: string) =>
    api.get("/admin/product-offers/search-products", { params: { q, limit: 30 } }).then((r) => r.data?.data ?? r.data),
  assistantGuides: () => api.get("/assistant/guides").then((r) => r.data?.data ?? r.data),
  advisorTraining: () => api.get("/advisor/admin/training").then((r) => r.data?.data ?? r.data),
  advisorPhrases: (params?: { source?: string; q?: string }) =>
    api.get("/advisor/admin/phrases", { params }).then((r) => r.data?.data ?? r.data),
  advisorQuestions: () => api.get("/advisor/admin/questions").then((r) => r.data?.data ?? r.data),
  assistantInsights: (days: number) =>
    api.get("/assistant/insights", { params: { days } }).then((r) => r.data?.data ?? r.data),
  homeBlocks: (worldId?: string) =>
    api
      .get("/home-blocks", { params: { active: 0, page: "home", ...(worldId ? { worldId } : {}) } })
      .then((r) => r.data?.data ?? r.data),
  offersBlocks: () => api.get("/home-blocks?active=0&page=offers").then((r) => r.data?.data ?? r.data),
  media: (params?: any) => api.get("/media", { params }).then((r) => r.data),
  mediaById: (id: string) => api.get(`/media/${id}`).then((r) => r.data?.data ?? r.data),
  mediaStats: () => api.get("/media/stats").then((r) => r.data?.data ?? r.data),
  users: (params?: any) => api.get("/users", { params }).then((r) => r.data),
  user: (id: string) => api.get(`/users/${id}`).then((r) => r.data?.data ?? r.data),
  reviews: (params?: any) => api.get("/reviews", { params }).then((r) => r.data),
  settings: () => api.get("/settings").then((r) => r.data?.data ?? r.data),
  inventoryOverview: () =>
    api.get("/sync/inventory/overview").then((r) => r.data?.data ?? r.data),
  inventoryStockAlerts: (params?: any) =>
    api.get("/sync/inventory/stock-alerts", { params }).then((r) => r.data),
  inventoryRuns: (params?: any) =>
    api.get("/sync/inventory/runs", { params }).then((r) => r.data),
  notifications: (params?: any) =>
    api.get("/notifications", { params: { admin: 1, ...params } }).then((r) => r.data),
  notificationStats: () => api.get("/notifications/stats").then((r) => r.data?.data ?? r.data),
  notificationDetail: (id: string) => api.get(`/notifications/${id}/detail`).then((r) => r.data?.data ?? r.data),
  notificationAudienceOptions: () => api.get("/notifications/audience/options").then((r) => r.data?.data ?? r.data),
  notificationOrderTemplates: () => api.get("/notifications/order-templates").then((r) => r.data?.data ?? r.data),
  notificationTestDevices: () => api.get("/notifications/test-devices").then((r) => r.data?.data ?? r.data),
  skinConcerns: (all = true) =>
    api.get("/skin-concerns", { params: { all: all ? 1 : 0 } }).then((r) => r.data?.data ?? r.data),
  shippingZones: () => api.get("/shipping/zones/all").then((r) => r.data?.data ?? r.data),
  salesReport: (params?: { from?: string; to?: string }) =>
    api.get("/reports/sales", { params }).then((r) => r.data?.data ?? r.data),
  addresses: (userId: string) =>
    api.get("/addresses", { params: { userId } }).then((r) => r.data?.data ?? r.data),
  loyalty: (userId: string) =>
    api.get(`/loyalty/users/${userId}`).then((r) => r.data?.data ?? r.data),
  homePreview: () => api.get("/home").then((r) => r.data?.data ?? r.data),
  worldsManage: () => api.get("/worlds/manage").then((r) => r.data?.data ?? r.data),
  /** الباقة كاملة بمنتجاتها وخطواتها (للتعديل). */
  packageAdmin: (id: string) => api.get(`/packages/${id}/admin`).then((r) => r.data?.data ?? r.data),
  /** منتجات مشكلة بشرة (لمحرّر الباركود). */
  skinConcernProducts: (id: string) =>
    api.get(`/skin-concerns/${id}/admin-products`).then((r) => r.data?.data ?? r.data),
  /** العرض في رئيسية كل عالم: skinGuide | routines | packages */
  showcase: (kind: string) => api.get(`/showcase/${kind}`).then((r) => r.data?.data ?? r.data),
};

export const mutations = {
  login: (email: string, password: string) =>
    api.post("/auth/login", { email, password }).then((r) => r.data?.data ?? r.data),

  createProduct: (data: any) => api.post("/products", data).then((r) => r.data?.data ?? r.data),
  updateProduct: (id: string, data: any) =>
    api.patch(`/products/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteProduct: (id: string) => api.delete(`/products/${id}`).then((r) => r.data),
  hideProductsWithoutImages: () =>
    api.post("/products/hide-without-images").then((r) => r.data?.data ?? r.data),
  dedupeProductImages: () =>
    api.post("/products/dedupe-images").then((r) => r.data?.data ?? r.data),
  reorderProducts: (brandId: string, ids: string[]) =>
    api.post("/products/reorder", { brandId, ids }).then((r) => r.data?.data ?? r.data),

  createCategory: (data: any) => api.post("/categories", data).then((r) => r.data?.data ?? r.data),
  updateCategory: (id: string, data: any) =>
    api.patch(`/categories/${id}`, data).then((r) => r.data?.data ?? r.data),
  /** يوجّه تلقائياً حسب مستوى القسم (رئيسي / فرعي / ثانوي). */
  saveCategory: (id: string, data: any, level?: "root" | "sub" | "tertiary") => {
    if (level === "sub") {
      return api.patch(`/subcategories/${id}`, data).then((r) => r.data?.data ?? r.data);
    }
    if (level === "tertiary") {
      return api.patch(`/tertiary-sections/${id}`, data).then((r) => r.data?.data ?? r.data);
    }
    return api.patch(`/categories/${id}`, data).then((r) => r.data?.data ?? r.data);
  },
  deleteCategory: (id: string) => api.delete(`/categories/${id}`).then((r) => r.data),

  createSubcategory: (data: any) =>
    api.post("/subcategories", data).then((r) => r.data?.data ?? r.data),
  updateSubcategory: (id: string, data: any) =>
    api.patch(`/subcategories/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteSubcategory: (id: string) => api.delete(`/subcategories/${id}`).then((r) => r.data),

  createTertiarySection: (data: any) =>
    api.post("/tertiary-sections", data).then((r) => r.data?.data ?? r.data),
  updateTertiarySection: (id: string, data: any) =>
    api.patch(`/tertiary-sections/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteTertiarySection: (id: string) => api.delete(`/tertiary-sections/${id}`).then((r) => r.data),

  createBrand: (data: any) => api.post("/brands", data).then((r) => r.data?.data ?? r.data),
  updateBrand: (id: string, data: any) =>
    api.patch(`/brands/${id}`, data).then((r) => r.data?.data ?? r.data),
  reorderBrands: (ids: string[]) =>
    api.post("/brands/reorder", { ids }).then((r) => r.data?.data ?? r.data),
  deleteBrand: (id: string, opts?: { reassignTo?: string }) =>
    api
      .delete(`/brands/${id}`, {
        params: opts?.reassignTo ? { reassignTo: opts.reassignTo } : undefined,
      })
      .then((r) => r.data),

  /** مطابقة براند أو إنشاؤه من اسم الكتالوج */
  resolveBrand: (data: {
    brandAr?: string;
    brandEn?: string;
    name?: string;
    logoUrl?: string;
    logoIsProductImage?: boolean;
    createIfMissing?: boolean;
  }) => api.post("/brands/resolve", data).then((r) => r.data?.data ?? r.data),

  /** مزامنة براندات المتاجر مع إزالة التكرار */
  syncBrandsFromCatalog: (data: {
    brands: Array<{
      name?: string;
      nameAr?: string;
      nameEn?: string;
      logoUrl?: string;
      logoIsProductImage?: boolean;
    }>;
    attachLogos?: boolean;
  }) => api.post("/brands/sync-from-catalog", data).then((r) => r.data?.data ?? r.data),

  createBrandCollection: (brandId: string, data: any) =>
    api.post(`/brands/${brandId}/collections`, data).then((r) => r.data?.data ?? r.data),
  updateBrandCollection: (collectionId: string, data: any) =>
    api.patch(`/brands/collections/${collectionId}`, data).then((r) => r.data?.data ?? r.data),
  deleteBrandCollection: (collectionId: string) =>
    api.delete(`/brands/collections/${collectionId}`).then((r) => r.data),

  updateOrderStatus: (id: string, data: any) =>
    api.patch(`/orders/${id}/status`, data).then((r) => r.data?.data ?? r.data),

  updateUser: (id: string, data: any) =>
    api.patch(`/users/${id}`, data).then((r) => r.data?.data ?? r.data),
  createStaff: (data: { name: string; phone: string; email?: string; password: string; role?: string }) =>
    api.post("/users/staff", data).then((r) => r.data?.data ?? r.data),
  setUserPassword: (id: string, password: string) =>
    api.post(`/users/${id}/password`, { password }).then((r) => r.data?.data ?? r.data),

  updateReview: (id: string, data: any) =>
    api.patch(`/reviews/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteReview: (id: string) => api.delete(`/reviews/${id}`).then((r) => r.data),

  updateSettings: (data: any) => api.patch("/settings", data).then((r) => r.data?.data ?? r.data),

  sendStockAlert: (data: { barcode: string; alertType: "RESTOCK" | "LOW_STOCK" }) =>
    api.post("/sync/inventory/stock-alerts/send", data).then((r) => r.data?.data ?? r.data),
  createNotification: (data: any) =>
    api.post("/notifications/send", data).then((r) => r.data?.data ?? r.data),
  resendNotification: (id: string) =>
    api.post(`/notifications/${id}/resend`).then((r) => r.data?.data ?? r.data),
  retryFailedNotification: (id: string) =>
    api.post(`/notifications/${id}/retry-failed`).then((r) => r.data?.data ?? r.data),
  cancelScheduledNotification: (id: string) =>
    api.post(`/notifications/${id}/cancel`).then((r) => r.data?.data ?? r.data),
  sendNotificationNow: (id: string) =>
    api.post(`/notifications/${id}/send-now`).then((r) => r.data?.data ?? r.data),
  rescheduleNotification: ({ id, scheduledAt }: { id: string; scheduledAt: string }) =>
    api.post(`/notifications/${id}/reschedule`, { scheduledAt }).then((r) => r.data?.data ?? r.data),
  previewNotificationAudience: (audience: any) =>
    api.post("/notifications/audience/preview", { audience }).then((r) => r.data?.data ?? r.data),
  testNotification: (data: any) => api.post("/notifications/test", data).then((r) => r.data?.data ?? r.data),
  saveNotificationOrderTemplates: (templates: any) =>
    api.put("/notifications/order-templates", { templates }).then((r) => r.data?.data ?? r.data),
  validateNotificationDevices: () => api.post("/notifications/devices/validate").then((r) => r.data?.data ?? r.data),
  checkNotificationCredentials: () => api.post("/notifications/credentials/check").then((r) => r.data?.data ?? r.data),
  deleteNotification: (id: string) => api.delete(`/notifications/${id}`).then((r) => r.data),

  createHomeBlock: (data: any) =>
    api.post("/home-blocks", data).then((r) => r.data?.data ?? r.data),
  deleteHomeBlock: (id: string) => api.delete(`/home-blocks/${id}`).then((r) => r.data),

  createBanner: (data: any) => api.post("/banners", data).then((r) => r.data?.data ?? r.data),
  updateBanner: (id: string, data: any) =>
    api.patch(`/banners/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteBanner: (id: string) => api.delete(`/banners/${id}`).then((r) => r.data),

  createPackage: (data: any) => api.post("/packages", data).then((r) => r.data?.data ?? r.data),
  updatePackage: (id: string, data: any) =>
    api.patch(`/packages/${id}`, data).then((r) => r.data?.data ?? r.data),
  deletePackage: (id: string) => api.delete(`/packages/${id}`).then((r) => r.data),
  saveShowcase: (kind: string, worldId: string, data: any) =>
    api.patch(`/showcase/${kind}/${worldId}`, data).then((r) => r.data?.data ?? r.data),

  createSkinConcern: (data: any) =>
    api.post("/skin-concerns", data).then((r) => r.data?.data ?? r.data),
  updateSkinConcern: (id: string, data: any) =>
    api.patch(`/skin-concerns/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteSkinConcern: (id: string) => api.delete(`/skin-concerns/${id}`).then((r) => r.data),

  updateWorld: (id: string, data: any) =>
    api.patch(`/worlds/${id}`, data).then((r) => r.data?.data ?? r.data),

  createShippingZone: (data: any) =>
    api.post("/shipping/zones", data).then((r) => r.data?.data ?? r.data),
  updateShippingZone: (id: string, data: any) =>
    api.patch(`/shipping/zones/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteShippingZone: (id: string) => api.delete(`/shipping/zones/${id}`).then((r) => r.data),
  createShippingArea: (data: any) =>
    api.post("/shipping/areas", data).then((r) => r.data?.data ?? r.data),
  updateShippingArea: (id: string, data: any) =>
    api.patch(`/shipping/areas/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteShippingArea: (id: string) => api.delete(`/shipping/areas/${id}`).then((r) => r.data),

  updateAdvisorTraining: (data: { running?: boolean; liveAi?: boolean; autoNew?: boolean }) =>
    api.patch("/advisor/admin/training", data).then((r) => r.data?.data ?? r.data),
  trainAdvisorNow: () => api.post("/advisor/admin/training/run").then((r) => r.data?.data ?? r.data),
  deleteAdvisorPhrase: (id: string) => api.delete(`/advisor/admin/phrases/${id}`).then((r) => r.data),
  rebuildAdvisor: () => api.post("/advisor/admin/rebuild").then((r) => r.data?.data ?? r.data),
  tryAdvisor: (message: string) => api.post("/advisor/admin/try", { message }).then((r) => r.data?.data ?? r.data),
  createAssistantGuide: (data: any) => api.post("/assistant/guides", data).then((r) => r.data?.data ?? r.data),
  updateAssistantGuide: (id: string, data: any) =>
    api.patch(`/assistant/guides/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteAssistantGuide: (id: string) => api.delete(`/assistant/guides/${id}`).then((r) => r.data),
  createProductOffer: (data: any) => api.post("/admin/product-offers", data).then((r) => r.data?.data ?? r.data),
  updateProductOffer: (id: string, data: any) =>
    api.patch(`/admin/product-offers/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteProductOffer: (id: string) => api.delete(`/admin/product-offers/${id}`).then((r) => r.data),
  previewProductOffer: (data: any) => api.post("/admin/product-offers/preview", data).then((r) => r.data?.data ?? r.data),
  duplicateProductOffer: (id: string) =>
    api.post(`/admin/product-offers/${id}/duplicate`).then((r) => r.data?.data ?? r.data),
  reconcileProductOffers: () => api.post("/admin/product-offers/reconcile").then((r) => r.data?.data ?? r.data),
  createCoupon: (data: any) => api.post("/coupons", data).then((r) => r.data?.data ?? r.data),
  updateCoupon: (id: string, data: any) =>
    api.patch(`/coupons/${id}`, data).then((r) => r.data?.data ?? r.data),
  deleteCoupon: (id: string) => api.delete(`/coupons/${id}`).then((r) => r.data),

  updateHomeBlock: (id: string, data: any) =>
    api.patch(`/home-blocks/${id}`, data).then((r) => r.data?.data ?? r.data),
  reorderHomeBlocks: (ids: string[]) =>
    api.post("/home-blocks/reorder", { ids }).then((r) => r.data?.data ?? r.data),

  deleteMedia: (id: string) => api.delete(`/media/${id}`).then((r) => r.data),

  uploadMediaBase64: (file: File, purpose?: string) => uploadMediaFile(file, purpose ?? "GENERAL"),
};
