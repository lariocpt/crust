import { parseJson } from "../source-kit/records";

/** Remove comments/trailing commas only outside strings, then use the strict JSON parser. */
export function parseJsonc(source: string): unknown {
  if (Buffer.byteLength(source) > 16 * 1024 * 1024) throw new Error("JSONC exceeds 16 MiB");
  let text = "";
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      text += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') {
      quoted = true;
      text += ch;
    } else if (ch === "/" && source[i + 1] === "/") {
      while (i + 1 < source.length && source[i + 1] !== "\n") i++;
      text += " ";
    } else if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) throw new Error("unterminated JSONC comment");
      i = end + 1;
      text += " ";
    } else text += ch;
  }
  let clean = "";
  quoted = false;
  escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      clean += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') {
      quoted = true;
      clean += ch;
    } else if (ch === "," && /^\s*[}\]]/.test(text.slice(i + 1))) {
      let previous = i - 1;
      while (previous >= 0 && /\s/.test(text[previous])) previous--;
      if (previous < 0 || /[{\[,:]/.test(text[previous])) {
        throw new Error("JSONC trailing comma has no preceding value");
      }
      clean += " ";
    } else clean += ch;
  }
  return parseJson(clean);
}
