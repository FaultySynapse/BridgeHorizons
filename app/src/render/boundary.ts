/**
 * The sides that belong to only one triangle, as pairs of node indices.
 * With anticlockwise triangles, the solid lies to the left of each.
 */
export function boundaryEdges(triangles: Uint32Array): Uint32Array {
  const edges = new Map<string, [number, number]>();
  for (let i = 0; i < triangles.length; i += 3) {
    const [a = 0, b = 0, c = 0] = triangles.subarray(i, i + 3);
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      // A neighbour runs along a shared side the other way.
      if (!edges.delete(`${to},${from}`)) edges.set(`${from},${to}`, [from, to]);
    }
  }
  return new Uint32Array([...edges.values()].flat());
}
