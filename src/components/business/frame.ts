// Shared by the Business pages (server and client components alike).

/** The private app shell supplies the phone width and safe area. */
export const BUSINESS_MAIN = "mx-auto flex w-full min-w-0 flex-col pb-[calc(var(--navh)+40px)]";
export const SIGNAL_MAIN = "zs go min-w-0";

export const BUSINESS_PATH = "/admin/business";
export const STOCK_HREF = "/admin/inventory";
/** A7 / A14 / D5 Ledger: every sale and purchase, by day or month (V6). */
export const LEDGER_HREF = "/admin/ledger";
/** "All sales": the Ledger's Sales tab. */
export const SALES_HREF = LEDGER_HREF;
/** Outside buyers' sales, to link to an account: under the Ledger (V6; /admin/sales/outside redirects here). */
export const OUTSIDE_HREF = `${LEDGER_HREF}/outside`;
