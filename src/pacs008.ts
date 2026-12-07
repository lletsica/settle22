import { attr, parseXml, text, toArray, XmlParseError } from "./xml.js";
import {
  AMOUNT_RE,
  CURRENCY_RE,
  ISO_DATETIME_RE,
  MAX35_TEXT,
  UETR_RE,
} from "./codes.js";
import { validationError, type ValidationError } from "./result.js";

export interface Pacs008GroupHeader {
  messageId?: string;
  creationDateTime?: string;
  numberOfTransactions?: string;
  settlementMethod?: string;
}

export interface Pacs008Transaction {
  instructionId?: string;
  endToEndId?: string;
  transactionId?: string;
  uetr?: string;
  /** Interbank settlement amount as a string, e.g. "1000.00". */
  amount?: string;
  /** Currency code from the amount's `Ccy` attribute. */
  currency?: string;
  chargeBearer?: string;
  debtorName?: string;
  creditorName?: string;
  remittanceInformation?: string;
  interbankSettlementDate?: string;
}

export interface Pacs008 {
  groupHeader: Pacs008GroupHeader;
  transactions: Pacs008Transaction[];
}

export interface Pacs008ParseResult {
  ok: boolean;
  message?: Pacs008;
  errors: ValidationError[];
}

/** Extract a typed pacs.008 view. Throws {@link XmlParseError} on malformed XML. */
export function parsePacs008(xml: string): Pacs008 {
  const root = parseXml(xml) as Record<string, any> | undefined;
  const doc = root?.Document ?? root ?? {};
  const message = doc.FIToFICstmrCdtTrf ?? {};
  const grp = message.GrpHdr ?? {};

  const transactions = toArray<any>(message.CdtTrfTxInf).map((tx: any): Pacs008Transaction => {
    const amountNode = tx?.IntrBkSttlmAmt;
    return {
      instructionId: text(tx?.PmtId?.InstrId),
      endToEndId: text(tx?.PmtId?.EndToEndId),
      transactionId: text(tx?.PmtId?.TxId),
      uetr: text(tx?.PmtId?.UETR),
      amount: text(amountNode),
      currency: attr(amountNode, "Ccy"),
      chargeBearer: text(tx?.ChrgBr),
      debtorName: text(tx?.Dbtr?.Nm),
      creditorName: text(tx?.Cdtr?.Nm),
      remittanceInformation: text(tx?.RmtInf?.Ustrd),
      interbankSettlementDate: text(tx?.IntrBkSttlmDt),
    };
  });

  return {
    groupHeader: {
      messageId: text(grp.MsgId),
      creationDateTime: text(grp.CreDtTm),
      numberOfTransactions: text(grp.NbOfTxs),
      settlementMethod: text(grp?.SttlmInf?.SttlmMtd),
    },
    transactions,
  };
}

export function validatePacs008(message: Pacs008): ValidationError[] {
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

  if (
    !grp.numberOfTransactions ||
    !/^\d+$/.test(grp.numberOfTransactions) ||
    Number(grp.numberOfTransactions) < 1
  ) {
    errors.push(
      validationError(
        "INVALID_NUMBER_OF_TRANSACTIONS",
        "groupHeader.numberOfTransactions",
        "NumberOfTransactions must be a positive integer",
      ),
    );
  }

  if (message.transactions.length === 0) {
    errors.push(
      validationError(
        "NO_TRANSACTIONS",
        "transactions",
        "At least one credit transfer transaction is required",
      ),
    );
  }

  message.transactions.forEach((tx, index) => {
    const path = `transactions[${index}]`;

    if (!tx.endToEndId) {
      errors.push(validationError("MISSING_END_TO_END_ID", `${path}.endToEndId`, "EndToEndId is required"));
    } else if (tx.endToEndId.length > MAX35_TEXT) {
      errors.push(
        validationError(
          "MISSING_END_TO_END_ID",
          `${path}.endToEndId`,
          `EndToEndId must be at most ${MAX35_TEXT} characters`,
        ),
      );
    }

    if (tx.amount === undefined) {
      errors.push(
        validationError("MISSING_AMOUNT", `${path}.amount`, "InterbankSettlementAmount is required"),
      );
    } else if (!AMOUNT_RE.test(tx.amount) || Number(tx.amount) <= 0) {
      errors.push(
        validationError(
          "INVALID_AMOUNT",
          `${path}.amount`,
          "Amount must be a positive decimal with up to 5 fractional digits",
        ),
      );
    }

    if (!tx.currency) {
      errors.push(validationError("INVALID_CURRENCY", `${path}.currency`, "Currency is required"));
    } else if (!CURRENCY_RE.test(tx.currency)) {
      errors.push(
        validationError(
          "INVALID_CURRENCY",
          `${path}.currency`,
          "Currency must be a 3-letter uppercase ISO 4217 code",
        ),
      );
    }

    if (tx.uetr !== undefined && !UETR_RE.test(tx.uetr)) {
      errors.push(validationError("INVALID_UETR", `${path}.uetr`, "UETR must be a valid UUID"));
    }
  });

  return errors;
}

/** Parse and validate in one call. Malformed XML is reported, never thrown. */
export function parseAndValidatePacs008(xml: string): Pacs008ParseResult {
  let message: Pacs008;
  try {
    message = parsePacs008(xml);
  } catch (error) {
    if (error instanceof XmlParseError) {
      return {
        ok: false,
        errors: [validationError("XML_MALFORMED", "", `Malformed XML: ${error.message}`)],
      };
    }
    throw error;
  }
  const errors = validatePacs008(message);
  return { ok: errors.length === 0, message, errors };
}
