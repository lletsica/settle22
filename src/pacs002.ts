import { parseXml, text, toArray, XmlParseError } from "./xml.js";
import { ISO_DATETIME_RE, MAX35_TEXT, PACS002_STATUS_CODES } from "./codes.js";
import { validationError, type ValidationError } from "./result.js";

export interface Pacs002GroupHeader {
  messageId?: string;
  creationDateTime?: string;
}

export interface Pacs002Transaction {
  /** ISO 20022 TransactionIndividualStatus code (e.g. ACSC, PDNG, RJCT). */
  status?: string;
  /** ISO 20022 reason code (`Rsn/Cd`), e.g. AM04, AC04, FF01. */
  reasonCode?: string;
  /** Proprietary reason code (`Rsn/Prtry`) when no ISO code applies. */
  reasonProprietary?: string;
  /** Free-text reason narrative (`Rsn/AddtlInf`). */
  reasonNarrative?: string;
  originalEndToEndId?: string;
  originalTransactionId?: string;
  originalUetr?: string;
  accountServicerReference?: string;
}

export interface Pacs002 {
  groupHeader: Pacs002GroupHeader;
  /** Original message id this report answers (OrgnlGrpInfAndSts/OrgnlMsgId). */
  originalMessageId?: string;
  /** Optional group-level status from OrgnlGrpInfAndSts/GrpSts. */
  groupStatus?: string;
  transactions: Pacs002Transaction[];
}

export interface Pacs002ParseResult {
  ok: boolean;
  message?: Pacs002;
  errors: ValidationError[];
}

/** Extract a typed pacs.002 view. Throws {@link XmlParseError} on malformed XML. */
export function parsePacs002(xml: string): Pacs002 {
  const root = parseXml(xml) as Record<string, any> | undefined;
  const doc = root?.Document ?? root ?? {};
  const message = doc.FIToFIPmtStsRpt ?? {};
  const grp = message.GrpHdr ?? {};

  const transactions = toArray<any>(message.TxInfAndSts).map((tx: any): Pacs002Transaction => ({
    status: text(tx?.Sts),
    reasonCode: text(tx?.Rsn?.Cd),
    reasonProprietary: text(tx?.Rsn?.Prtry),
    reasonNarrative: text(tx?.Rsn?.AddtlInf),
    originalEndToEndId: text(tx?.OrgnlEndToEndId),
    originalTransactionId: text(tx?.OrgnlTxId),
    originalUetr: text(tx?.OrgnlUETR),
    accountServicerReference: text(tx?.AcctSvcrRef),
  }));

  return {
    groupHeader: {
      messageId: text(grp.MsgId),
      creationDateTime: text(grp.CreDtTm),
    },
    originalMessageId: text(message?.OrgnlGrpInfAndSts?.OrgnlMsgId),
    groupStatus: text(message?.OrgnlGrpInfAndSts?.GrpSts),
    transactions,
  };
}

export function validatePacs002(message: Pacs002): ValidationError[] {
  const errors: ValidationError[] = [];
  const grp = message.groupHeader;

  if (!grp.messageId) {
    errors.push(validationError("MISSING_MSG_ID", "groupHeader.messageId", "MessageId is required"));
  } else if (grp.messageId.length > MAX35_TEXT) {
    errors.push(
      validationError(
        "MISSING_MSG_ID",
        "groupHeader.messageId",
        `MessageId must be at most ${MAX35_TEXT} characters`,
      ),
    );
  }

  if (!grp.creationDateTime) {
    errors.push(
      validationError(
        "INVALID_CREATION_DATETIME",
        "groupHeader.creationDateTime",
        "CreationDateTime is required",
      ),
    );
  } else if (!ISO_DATETIME_RE.test(grp.creationDateTime)) {
    errors.push(
      validationError(
        "INVALID_CREATION_DATETIME",
        "groupHeader.creationDateTime",
        "CreationDateTime must be a valid ISO 8601 date-time",
      ),
    );
  }

  if (message.groupStatus !== undefined && !PACS002_STATUS_CODES.has(message.groupStatus)) {
    errors.push(validationError("INVALID_STATUS", "groupStatus", `Unknown status code: ${message.groupStatus}`));
  }

  if (message.transactions.length === 0 && message.groupStatus === undefined) {
    errors.push(
      validationError(
        "NO_STATUS",
        "transactions",
        "At least one transaction status or a group status is required",
      ),
    );
  }

  message.transactions.forEach((tx, index) => {
    const path = `transactions[${index}]`;
    if (!tx.status) {
      errors.push(validationError("MISSING_STATUS", `${path}.status`, "Status is required"));
    } else if (!PACS002_STATUS_CODES.has(tx.status)) {
      errors.push(validationError("INVALID_STATUS", `${path}.status`, `Unknown status code: ${tx.status}`));
    }
  });

  return errors;
}

/** Parse and validate in one call. Malformed XML is reported, never thrown. */
export function parseAndValidatePacs002(xml: string): Pacs002ParseResult {
  let message: Pacs002;
  try {
    message = parsePacs002(xml);
  } catch (error) {
    if (error instanceof XmlParseError) {
      return {
        ok: false,
        errors: [validationError("XML_MALFORMED", "", `Malformed XML: ${error.message}`)],
      };
    }
    throw error;
  }
  const errors = validatePacs002(message);
  return { ok: errors.length === 0, message, errors };
}
