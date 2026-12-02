// Reads the one file inside a zip archive, for Cliopatria, which ships its GeoJSON as `cliopatria.geojson.zip` (the pinned file in sources/).
// The archive is read in memory with node:zlib, so no package is added and nothing is written to disk: sources/ keeps exactly the bytes the manifest pins.
// Only the plain case is accepted: one entry, stored or deflated, not encrypted, not zip64; the entry's sizes and CRC-32 must match what the archive says.
import { crc32, inflateRawSync } from "node:zlib";

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The bytes of the archive's only entry, which must be called `name`. Throws a message starting `zip:` for anything else. */
export function unzipOnly(zip: Buffer, name: string): Buffer {
  // The end-of-central-directory record is 22 bytes plus a comment of up to 65535, so it starts within the last 65557 bytes.
  let eocd = -1;
  for (let at = zip.length - 22; at >= 0 && at >= zip.length - 65557; at--) {
    if (zip.readUInt32LE(at) === EOCD) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip: not a zip archive (no end record)");
  const entries = zip.readUInt16LE(eocd + 10);
  const cdOffset = zip.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdOffset === 0xffffffff) throw new Error("zip: zip64 archives are not read");
  if (entries !== 1 || zip.readUInt16LE(eocd + 8) !== 1) throw new Error(`zip: expected one entry, the archive lists ${entries}`);
  if (cdOffset + 46 > eocd || zip.readUInt32LE(cdOffset) !== CENTRAL) throw new Error("zip: the central directory is not where the end record says");
  const flags = zip.readUInt16LE(cdOffset + 8);
  const method = zip.readUInt16LE(cdOffset + 10);
  const crc = zip.readUInt32LE(cdOffset + 16);
  const packed = zip.readUInt32LE(cdOffset + 20);
  const size = zip.readUInt32LE(cdOffset + 24);
  const nameLength = zip.readUInt16LE(cdOffset + 28);
  const local = zip.readUInt32LE(cdOffset + 42);
  const entryName = zip.toString("utf8", cdOffset + 46, cdOffset + 46 + nameLength);
  if (entryName !== name) throw new Error(`zip: the archive's entry is not ${name}`);
  if (flags & 1) throw new Error("zip: the entry is encrypted");
  if (local + 30 > zip.length || zip.readUInt32LE(local) !== LOCAL) throw new Error("zip: the entry's local header is not where the directory says");
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  if (start + packed > cdOffset) throw new Error("zip: the entry's data runs past the central directory");
  const data = zip.subarray(start, start + packed);
  let out: Buffer;
  if (method === 0) out = Buffer.from(data);
  else if (method === 8) {
    try {
      out = inflateRawSync(data);
    } catch (e) {
      throw new Error(`zip: the entry does not inflate: ${(e as Error).message}`);
    }
  } else throw new Error(`zip: compression method ${method} is not read`);
  if (out.length !== size) throw new Error(`zip: the entry is ${out.length} bytes, the archive says ${size}`);
  if (crc32(out) !== crc) throw new Error("zip: the entry's CRC-32 does not match the archive's");
  return out;
}
