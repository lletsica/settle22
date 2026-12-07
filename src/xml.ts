import { XMLParser, XMLValidator } from "fast-xml-parser";

/** Thrown when the input is not well-formed XML. */
export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlParseError";
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  // Keep element text as strings so amounts are never coerced to lossy numbers.
  parseTagValue: false,
  trimValues: true,
});

/**
 * Parse a well-formed XML string into a plain object with namespace prefixes
 * removed. Throws {@link XmlParseError} when the XML is malformed.
 */
export function parseXml(xml: string): unknown {
  const result = XMLValidator.validate(xml);
  if (result !== true) {
    const detail =
      typeof result === "object" && result.err
        ? `${result.err.msg} (line ${result.err.line})`
        : "malformed XML";
    throw new XmlParseError(detail);
  }
  return parser.parse(xml);
}

/** Normalize a value that may be a single item or an array into an array. */
export function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Read the text content of a parsed node (handles `#text` when attributes exist). */
export function text(node: unknown): string | undefined {
  if (node === undefined || node === null) return undefined;
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (typeof node === "object" && "#text" in (node as Record<string, unknown>)) {
    return String((node as Record<string, unknown>)["#text"]);
  }
  return undefined;
}

/** Read an attribute of a parsed node, e.g. `attr(node, "Ccy")`. */
export function attr(node: unknown, name: string): string | undefined {
  if (node && typeof node === "object" && `@_${name}` in (node as Record<string, unknown>)) {
    return String((node as Record<string, unknown>)[`@_${name}`]);
  }
  return undefined;
}
