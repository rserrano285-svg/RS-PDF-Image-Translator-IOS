/** The four corners of a rotated line box, in image pixels. */
export function boxCorners(geometry, width, height) {
    const cx = geometry.cx * width;
    const cy = geometry.cy * height;
    const halfW = (geometry.w * width) / 2;
    const halfH = (geometry.h * height) / 2;
    const radians = (geometry.angle * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return [
        [-halfW, -halfH],
        [halfW, -halfH],
        [halfW, halfH],
        [-halfW, halfH],
    ].map(([dx, dy]) => ({
        x: cx + dx * cos - dy * sin,
        y: cy + dx * sin + dy * cos,
    }));
}
const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Andrew's monotone chain. Returns the hull counter-clockwise. */
export function convexHull(points) {
    if (points.length < 3)
        return [...points];
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const build = (input) => {
        const chain = [];
        for (const point of input) {
            while (chain.length >= 2) {
                const last = chain[chain.length - 1];
                const prev = chain[chain.length - 2];
                if (cross(prev, last, point) > 0)
                    break;
                chain.pop();
            }
            chain.push(point);
        }
        chain.pop();
        return chain;
    };
    return [...build(sorted), ...build([...sorted].reverse())];
}
/**
 * Paint the hull, grown and with its corners rounded.
 *
 * Stroking the path with a round-joined line of width `2 * pad` and then
 * filling it does both jobs at once: the stroke straddles the outline, so the
 * shape grows by `pad` in every direction and every corner comes out rounded.
 */
export function fillHull(ctx, hull, colour, pad) {
    if (hull.length < 3)
        return;
    ctx.save();
    ctx.beginPath();
    const [first, ...rest] = hull;
    ctx.moveTo(first.x, first.y);
    for (const point of rest)
        ctx.lineTo(point.x, point.y);
    ctx.closePath();
    ctx.fillStyle = colour;
    if (pad > 0) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = pad * 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
    }
    ctx.fill();
    ctx.restore();
}
