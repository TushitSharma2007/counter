// Supabase client, typed repositories and the offline outbox. The only package that imports @supabase/*.
export { createDb, type Db } from './client.ts';
export { PinLoginRequest, PinLoginResponse, type PinLoginFailure } from './contracts/auth-pin.ts';
export { readDbConfig, type DbConfig } from './env.ts';
export { checkHealth } from './health.ts';
export {
  checkPinOffline,
  DeviceCredentials,
  DeviceNotRegisteredError,
  ensurePersonalDevice,
  myPersonalDevices,
  fetchRoster,
  getMe,
  listManagedOutlets,
  pinLogin,
  PersonalDevice,
  PIN_ROLES,
  registerDevice,
  Roster,
  signInWithPassword,
  signOut,
  type ManagedOutlet,
  type Me,
  type PinLoginResult,
  type RosterMember,
} from './staff-auth.ts';
export { GST_SLABS_BP, ItemInput, ModifierGroupInput } from './contracts/menu.ts';
export {
  fetchBillingContext,
  fetchItemOverrides,
  fetchItemVariants,
  fetchMenu,
  fetchOutletOverrides,
  saveCategory,
  saveItem,
  saveModifierGroup,
  setOutletOverride,
  type BillingContext,
  type FoodType,
  type Menu,
  type MenuCategory,
  type MenuItem,
  type MenuModifier,
  type MenuModifierGroup,
  type MenuVariant,
  type OutletOverride,
} from './menu.ts';
export { STAFF_ROLES, StaffCreateRequest, StaffCreateResponse } from './contracts/staff.ts';
export {
  createPairingCode,
  createStaff,
  formatPairingCode,
  FriendlyError,
  listDevices,
  listStaff,
  pairDevice,
  PairingCode,
  revokeDevice,
  setStaffPin,
  StaffMember,
  updateStaff,
  type DeviceRow,
} from './staff.ts';
export {
  effectivePayments,
  Outbox,
  serverLastBillSeq,
  serverLastKotSeq,
  kotsOnServer,
  type SyncProblem,
  serverOpenShift,
  syncOutbox,
  type PaymentChange,
  type StoredBill,
  type StoredReceipt,
  type StoredRunningOrder,
  type StoredShift,
  type StoredShiftEvent,
  type SyncResult,
  type SyncStatus,
  type VoidRequest,
} from './outbox.ts';
export {
  fetchBusinessDetails,
  fetchOutletDetails,
  updateBusinessDetails,
  updateOutletDetails,
  type BusinessDetails,
  type OutletDetails,
} from './settings.ts';
export {
  addDiscountPreset,
  addTables,
  listDiscountPresets,
  listTables,
  removeDiscountPreset,
  removeTable,
  type DiscountPreset,
} from './floor.ts';
export {
  cancelStockOrder,
  createStore,
  fetchStockNeeds,
  listStockOrders,
  placeStockOrder,
  receiveStockOrder,
  sendStockOrder,
  StockOrderInput,
  type MaterialNeed,
  type StockOrder,
  type StockOrderLine,
} from './stock-orders.ts';
export {
  addPlatformPayout,
  fetchPlatformReport,
  fetchPlatformSettings,
  PayoutInput,
  removePlatformPayout,
  savePlatformSettings,
  type PlatformPayout,
  type PlatformReport,
  type PlatformSettings,
} from './platforms.ts';
export { fetchFeedback, type FeedbackReport } from './feedback.ts';
export { fetchBills, voidBillFromPhone, type ServerBill } from './bills.ts';
export { fetchCashMovements, fetchLogBook, type LogBookDay, type LogBookShift } from './logbook.ts';
export {
  backOfficeLocked,
  fetchMySubscription,
  setOwnPassword,
  verifySetupLink,
} from './subscription.ts';
export type { Subscription, SubscriptionState } from './contracts/hq.ts';
export { fetchSalesSummary, watchBills, type SalesSummary } from './dashboard.ts';
export {
  fetchReportExtras,
  fetchSalesReport,
  type ReportExtras,
  type SalesReport,
} from './reports.ts';
export {
  EXPENSE_CATEGORIES,
  ExpenseInput,
  fetchProfitAndLoss,
  listExpenses,
  PAID_VIA,
  removeExpense,
  saveExpense,
  type Expense,
  type ProfitAndLoss,
} from './expenses.ts';
export {
  fetchItemProfit,
  fetchStock,
  fetchStockReport,
  listMaterials,
  listMovements,
  listPurchases,
  listRecipeLines,
  listVendors,
  MaterialInput,
  ProductionInput,
  PurchaseInput,
  recordProduction,
  recordPurchase,
  recordStockChange,
  saveBatchRecipe,
  saveMaterial,
  saveRecipe,
  saveVendor,
  setMaterialActive,
  StockChangeInput,
  transferStock,
  TransferInput,
  UNITS,
  VendorInput,
  type ItemProfit,
  type Material,
  type Movement,
  type MovementKind,
  type Purchase,
  type RecipeLine,
  type StockLevel,
  type StockReportRow,
  type Unit,
  type Vendor,
} from './inventory.ts';
export {
  customerBills,
  listCustomers,
  lookupCustomer,
  saveCustomer,
  type Customer,
  type CustomerBill,
  type CustomerGlance,
  type CustomerList,
  type Segment,
} from './customers.ts';
export {
  fetchOutletLive,
  setKotStatus,
  watchOutletLive,
  type DeviceAuth,
  type LiveAdvance,
  type LiveKot,
  type LiveOrder,
} from './live.ts';
export { fetchOutletSops, listSops, saveSop, type Sop, type SopTarget } from './sops.ts';
export {
  fetchCustomerDue,
  fetchDueList,
  type CustomerDue,
  type DueList,
  type DueRow,
} from './dues.ts';
export {
  addSummaryEmail,
  createTelegramLink,
  fetchDailySummary,
  fetchSummaryServices,
  fetchSummarySetup,
  removeSummaryRecipient,
  saveSendHour,
  sendTestSummary,
  SummaryEmail,
  type SummaryRecipient,
  type SummaryServices,
  type SummarySetup,
  type TestResult,
} from './summary.ts';
export {
  fetchOutletSheets,
  fetchSheetsConnected,
  updateSheetsNow,
  type OutletSheets,
} from './sheets.ts';
