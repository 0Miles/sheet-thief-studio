// Small MusicXML files for the import tests.

/** What the first measure of a part starts with: 4/4 in C major, four divisions a quarter, a bass clef on the second staff. */
export const ATTRIBUTES = (staves: number) =>
  `<attributes><divisions>4</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>` +
  (staves > 1 ? `<staves>${staves}</staves>` : "") +
  Array.from({ length: staves }, (_, index) => `<clef number="${index + 1}"><sign>${index === 1 ? "F" : "G"}</sign><line>${index === 1 ? 4 : 2}</line></clef>`).join("") +
  `</attributes>`;

/** A file of parts, each given as its measures. */
export function xmlOf(title: string | undefined, parts: string[]): Uint8Array {
  const list = parts.map((_, index) => `<score-part id="P${index + 1}"><part-name>Part ${index + 1}</part-name></score-part>`).join("");
  const body = parts.map((measures, index) => `<part id="P${index + 1}">${measures}</part>`).join("");
  const work = title === undefined ? "" : `<work><work-title>${title}</work-title></work>`;
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">${work}<part-list>${list}</part-list>${body}</score-partwise>`);
}

/** One part of one bar of 4/4, its notes as given (a whole rest by default). */
export function musicXml({ title, staves = 1, notes = `<note><rest/><duration>16</duration><voice>1</voice></note>` }: { title?: string; staves?: number; notes?: string }): Uint8Array {
  return xmlOf(title, [`<measure number="1">${ATTRIBUTES(staves)}${notes}</measure>`]);
}

/** A zip archive of files that are not compressed. */
function zipOf(files: Record<string, Uint8Array>): Uint8Array {
  const parts = Object.entries(files).flatMap(([name, bytes]) => {
    const encoded = new TextEncoder().encode(name);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, encoded.length, true);
    return [new Uint8Array(header.buffer), encoded, bytes];
  });
  return new Uint8Array([...parts.flatMap((part) => [...part]), 0x50, 0x4b, 0x05, 0x06]);
}

/** A MusicXML file as a compressed one (`.mxl`). */
export function compressedXml(file: Uint8Array): Uint8Array {
  const container = `<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;
  return zipOf({ "META-INF/container.xml": new TextEncoder().encode(container), "score.xml": file });
}
