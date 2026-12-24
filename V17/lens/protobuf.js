/**
 * A minimal protobuf codec.
 *
 * Only what the Lens endpoint needs: varints, length-delimited fields and
 * fixed32 floats. A full runtime costs ~24 kB gzipped here because its
 * descriptors cannot be tree-shaken, which is a lot for a script that parses on
 * every page load. Field numbers still come from the real .proto files — see
 * `gen/fields.ts` and `scripts/gen-fields.ts`.
 *
 * The reader is schema-less by design: it returns `{ fieldNumber: [values] }`
 * and callers navigate it with the helpers at the bottom, so reading one more
 * field costs one line at the call site.
 */
export const Wire = {
    Varint: 0,
    Fixed64: 1,
    Length: 2,
    Fixed32: 5,
};
/**
 * A varint, the way the spec writes one.
 *
 * A negative `int32`/`int64` is sign-extended to 64 bits and so always takes
 * ten bytes. Looping on the signed value instead never terminates for it:
 * `-1n >> 7n` is `-1n`, which is still not under 128.
 */
export function encodeVarint(value) {
    if (typeof value === 'number' && !Number.isInteger(value)) {
        throw new RangeError(`${value} is not an integer, so it has no varint encoding`);
    }
    let v = BigInt.asUintN(64, BigInt(value));
    const out = [];
    while (v > 127n) {
        out.push(Number(v & 127n) | 128);
        v >>= 7n;
    }
    out.push(Number(v));
    return out;
}
/**
 * Chainable writer. Zero and empty values are skipped, matching proto3
 * semantics and what the server expects.
 */
export function writer() {
    const parts = [];
    const self = {
        raw(bytes) {
            parts.push(bytes);
            return self;
        },
        tag(field, wire) {
            return self.raw(encodeVarint(field * 8 + wire));
        },
        int(field, value) {
            if (!value)
                return self;
            return self.tag(field, Wire.Varint).raw(encodeVarint(value));
        },
        str(field, value) {
            if (!value)
                return self;
            const bytes = new TextEncoder().encode(value);
            return self.tag(field, Wire.Length).raw(encodeVarint(bytes.length)).raw(bytes);
        },
        bytes(field, value) {
            if (!value || !value.length)
                return self;
            return self.tag(field, Wire.Length).raw(encodeVarint(value.length)).raw(value);
        },
        float(field, value) {
            if (!value)
                return self;
            const out = new Uint8Array(4);
            new DataView(out.buffer).setFloat32(0, value, true);
            return self.tag(field, Wire.Fixed32).raw(out);
        },
        sub(field, build) {
            const inner = writer();
            build(inner);
            const bytes = inner.finish();
            if (!bytes.length)
                return self;
            return self.tag(field, Wire.Length).raw(encodeVarint(bytes.length)).raw(bytes);
        },
        finish() {
            let length = 0;
            for (const part of parts)
                length += part.length;
            const out = new Uint8Array(length);
            let offset = 0;
            for (const part of parts) {
                out.set(part, offset);
                offset += part.length;
            }
            return out;
        },
    };
    return self;
}
/** The longest a 64-bit value can take: ten groups of seven bits. */
const MAX_VARINT_BYTES = 10;
/**
 * Decode one message. Unknown fields come along rather than being dropped.
 *
 * Input is a server's response, so it is not trusted to be well formed: every
 * length is checked against what is actually left before it is used. Without
 * that, `subarray` clamps silently and a lying length yields a short field that
 * decodes as something else entirely, instead of an error that says why.
 */
export function decode(buf) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const out = {};
    let p = 0;
    const readVarint = () => {
        let shift = 0n;
        let result = 0n;
        for (let read = 0; read < MAX_VARINT_BYTES; read += 1) {
            const byte = buf[p++];
            if (byte === undefined)
                throw new Error('Truncated protobuf varint');
            result |= BigInt(byte & 127) << shift;
            if (!(byte & 128))
                return result;
            shift += 7n;
        }
        throw new Error(`Malformed protobuf varint at byte ${p}: longer than ${MAX_VARINT_BYTES} bytes`);
    };
    const need = (count, what) => {
        if (count < 0 || p + count > buf.length) {
            throw new Error(`Truncated protobuf ${what}: needs ${count} bytes at byte ${p}, ${buf.length - p} left`);
        }
    };
    while (p < buf.length) {
        const key = Number(readVarint());
        const field = key >> 3;
        const wire = key & 7;
        let value;
        switch (wire) {
            case Wire.Varint:
                value = readVarint();
                break;
            case Wire.Fixed64:
                need(8, 'fixed64');
                value = view.getFloat64(p, true);
                p += 8;
                break;
            case Wire.Length: {
                const length = Number(readVarint());
                need(length, 'length-delimited field');
                value = buf.subarray(p, p + length);
                p += length;
                break;
            }
            case Wire.Fixed32:
                need(4, 'fixed32');
                value = view.getFloat32(p, true);
                p += 4;
                break;
            default:
                throw new Error(`Unsupported protobuf wire type ${wire} at byte ${p}`);
        }
        (out[field] ??= []).push(value);
    }
    return out;
}
// -------------------------------------------------------------- navigation
export function one(msg, field) {
    return msg?.[field]?.[0];
}
export function all(msg, field) {
    return msg?.[field] ?? [];
}
export function bytes(msg, field) {
    const value = one(msg, field);
    return value instanceof Uint8Array ? value : null;
}
export function sub(msg, field) {
    const value = bytes(msg, field);
    return value ? decode(value) : null;
}
export function subs(msg, field) {
    return all(msg, field)
        .filter((value) => value instanceof Uint8Array)
        .map(decode);
}
export function text(msg, field) {
    const value = bytes(msg, field);
    return value ? new TextDecoder().decode(value) : '';
}
export function num(msg, field, fallback = 0) {
    const value = one(msg, field);
    if (value === undefined || value instanceof Uint8Array)
        return fallback;
    return Number(value);
}
