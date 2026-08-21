// Generic layered ("Sugiyama-style") layout for the agent graph diagram.
//
// Deliberately generic rather than hand-positioning the six known node
// ids: it computes each node's layer as its longest-path distance from a
// root (a node with no incoming edges), then stacks nodes that share a
// layer evenly down that column. For the pipeline described in
// API_CONTRACT.md this naturally produces exactly the layout the brief
// asks for — start | retrieve_vector/retrieve_keyword (stacked) |
// combine_rank | generate | end — without hand-coding it, so it keeps
// working if the graph's real shape ever drifts (per the contract's
// "introspected, not hand-duplicated" note for the backend side).
export function computeGraphLayout(
  nodes,
  edges,
  { width, height, marginX = 90, marginY = 46 } = {},
) {
  const ids = nodes.map((n) => n.id);
  const idSet = new Set(ids);
  const outgoing = new Map(ids.map((id) => [id, []]));
  const indegree = new Map(ids.map((id) => [id, 0]));

  edges.forEach(({ from, to }) => {
    if (!idSet.has(from) || !idSet.has(to)) return;
    outgoing.get(from).push(to);
    indegree.set(to, indegree.get(to) + 1);
  });

  const layer = new Map(ids.map((id) => [id, 0]));
  const work = new Map(indegree);
  const queue = ids.filter((id) => indegree.get(id) === 0);
  const visited = new Set(queue);

  while (queue.length) {
    const id = queue.shift();
    for (const next of outgoing.get(id)) {
      layer.set(next, Math.max(layer.get(next), layer.get(id) + 1));
      work.set(next, work.get(next) - 1);
      if (work.get(next) === 0 && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  // Any node untouched by the walk above (disconnected/cyclic edge case)
  // just stays at layer 0 rather than crashing the layout.

  const maxLayer = Math.max(0, ...ids.map((id) => layer.get(id)));
  const columnCount = maxLayer + 1;
  const colStep = columnCount > 1 ? (width - marginX * 2) / (columnCount - 1) : 0;

  const byLayer = new Map();
  nodes.forEach((node) => {
    const l = layer.get(node.id);
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l).push(node.id);
  });

  const positions = new Map();
  byLayer.forEach((idsInLayer, l) => {
    const x = columnCount === 1 ? width / 2 : marginX + l * colStep;
    const slot = (height - marginY * 2) / idsInLayer.length;
    idsInLayer.forEach((id, i) => {
      positions.set(id, { x, y: marginY + slot * (i + 0.5) });
    });
  });

  return positions;
}
