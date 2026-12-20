type ZipEntryInput = {
  name: string;
  content: Buffer | string;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buffer: Buffer): number => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const dosDateTime = (): { time: number; date: number } => {
  const now = new Date();
  const year = Math.max(1980, now.getFullYear());
  const time =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const date =
    (((year - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);
  return { time, date };
};

export const createZipBuffer = (entries: ZipEntryInput[]): Buffer => {
  if (entries.length === 0) {
    throw new Error("ZIP archive needs at least one entry");
  }

  const { time, date } = dosDateTime();
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const data = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content, "utf8");
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    localParts.push(local, name, data);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
};

export type ZipValidation = {
  valid: boolean;
  entries: string[];
  error?: string;
};

export const validateZipBuffer = (buffer: Buffer): ZipValidation => {
  if (!buffer || buffer.length < 22) {
    return { valid: false, entries: [], error: "file is too small to be a ZIP" };
  }
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    return { valid: false, entries: [], error: "missing ZIP local header" };
  }

  let eocd = -1;
  const minEocd = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= minEocd; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    return { valid: false, entries: [], error: "missing ZIP end record" };
  }

  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (entryCount === 0) {
    return { valid: false, entries: [], error: "ZIP archive is empty" };
  }
  if (centralOffset + centralSize > eocd || centralOffset > buffer.length) {
    return { valid: false, entries: [], error: "invalid central directory bounds" };
  }

  const entries: string[] = [];
  let pos = centralOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) {
      return { valid: false, entries, error: "invalid central directory entry" };
    }

    const compression = buffer.readUInt16LE(pos + 10);
    const checksum = buffer.readUInt32LE(pos + 16);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);

    if (pos + 46 + nameLength + extraLength + commentLength > buffer.length) {
      return { valid: false, entries, error: "central directory entry is truncated" };
    }
    const name = buffer
      .subarray(pos + 46, pos + 46 + nameLength)
      .toString("utf8");

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      return { valid: false, entries, error: "invalid local file header" };
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > buffer.length) {
      return { valid: false, entries, error: "file data is truncated" };
    }
    if (compression === 0) {
      const data = buffer.subarray(dataStart, dataStart + compressedSize);
      if (uncompressedSize !== compressedSize) {
        return { valid: false, entries, error: "stored entry size mismatch" };
      }
      if (crc32(data) !== checksum) {
        return { valid: false, entries, error: "CRC mismatch" };
      }
    }

    entries.push(name);
    pos += 46 + nameLength + extraLength + commentLength;
  }

  return { valid: true, entries };
};
