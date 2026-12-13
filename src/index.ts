/**
 * settle22 — open-source ISO 20022 <-> stablecoin settlement adapter.
 *
 * Stage 1, milestone M1: parsing and validation of ISO 20022 pacs.008
 * (credit transfer) and pacs.002 (payment status report).
 */
export const VERSION = "0.1.0";

export * from "./xml.js";
export * from "./result.js";
export * from "./codes.js";
export * from "./pacs008.js";
export * from "./pacs002.js";
export * from "./settlement.js";
export * from "./status-mapper.js";
export * from "./demo.js";
