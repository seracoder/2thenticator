// Minimal protobuf reader for Google Authenticator export payloads
// (otpauth-migration://offline?data=...). Handles just what the MigrationPayload
// schema needs: varints and length-delimited fields.
export interface ProtobufField {
  field: number;
  wire: 0 | 2 | 5 | 1;
  varint?: bigint;
  bytes?: Uint8Array;
}

export function parseProtobuf(buffer: Uint8Array): ProtobufField[] {
  const fields: ProtobufField[] = [];
  let i = 0;
  const readVarint = (): bigint => {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (i >= buffer.length) throw new Error('Truncated varint');
      const b = buffer[i++]!;
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result;
      shift += 7n;
      if (shift > 63n) throw new Error('Varint too long');
    }
  };
  while (i < buffer.length) {
    const tag = readVarint();
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n) as ProtobufField['wire'];
    if (wire === 0) {
      fields.push({ field, wire, varint: readVarint() });
    } else if (wire === 2) {
      const len = Number(readVarint());
      if (i + len > buffer.length) throw new Error('Truncated bytes field');
      fields.push({ field, wire, bytes: buffer.subarray(i, i + len) });
      i += len;
    } else if (wire === 5) {
      fields.push({ field, wire, bytes: buffer.subarray(i, i + 4) });
      i += 4;
    } else if (wire === 1) {
      fields.push({ field, wire, bytes: buffer.subarray(i, i + 8) });
      i += 8;
    } else {
      throw new Error(`Unsupported wire type ${wire}`);
    }
  }
  return fields;
}

export function fieldsOf(buffer: Uint8Array | undefined, field: number): ProtobufField[] {
  if (!buffer) return [];
  return parseProtobuf(buffer).filter((f) => f.field === field);
}

export function bytesValue(f: ProtobufField | undefined): Uint8Array | undefined {
  return f?.bytes;
}

export function stringValue(f: ProtobufField | undefined): string {
  if (!f?.bytes) return '';
  return new TextDecoder().decode(f.bytes);
}

export function numberValue(f: ProtobufField | undefined): number {
  return f?.varint === undefined ? 0 : Number(f.varint);
}

// ---- Google Authenticator MigrationPayload (field numbers per the known schema) ----
export interface MigrationOtp {
  secret: Uint8Array; // raw bytes
  name: string; // "Issuer:account"
  issuer: string;
  algorithm: 0 | 1 | 2 | 3; // 0 unspecified, 1 SHA1, 2 SHA256, 3 SHA512
  digits: 0 | 1 | 2; // 0 unspecified, 1 = 6, 2 = 8
  type: 0 | 1 | 2; // 0 unspecified, 1 HOTP, 2 TOTP
  counter: number;
}

export function parseMigrationPayload(dataB64: string): MigrationOtp[] {
  const normalized = dataB64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const root = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) root[i] = bin.charCodeAt(i);

  return fieldsOf(root, 1).map((f): MigrationOtp => {
    const params = f.bytes!;
    return {
      secret: bytesValue(fieldsOf(params, 1)[0]) ?? new Uint8Array(),
      name: stringValue(fieldsOf(params, 2)[0]),
      issuer: stringValue(fieldsOf(params, 3)[0]),
      algorithm: numberValue(fieldsOf(params, 4)[0]) as MigrationOtp['algorithm'],
      digits: numberValue(fieldsOf(params, 5)[0]) as MigrationOtp['digits'],
      type: numberValue(fieldsOf(params, 6)[0]) as MigrationOtp['type'],
      counter: numberValue(fieldsOf(params, 7)[0]),
    };
  });
}

export interface MigrationMeta {
  version: number;
  batchSize: number; // how many QR codes Google split the export into
  batchIndex: number; // 0-based index of this QR code
  batchId: number;
}

/** Batch info from a Google Authenticator export payload (fields 2-5 of MigrationPayload). */
export function parseMigrationMeta(dataB64: string): MigrationMeta {
  const normalized = dataB64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const root = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) root[i] = bin.charCodeAt(i);
  const get = (field: number): number => numberValue(fieldsOf(root, field)[0]);
  return { version: get(2), batchSize: get(3) || 1, batchIndex: get(4), batchId: get(5) };
}
