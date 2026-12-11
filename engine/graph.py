"""Graf osiągalności dla atakującego, który przejął urządzenie IoT.

Model (pesymistyczny, opisany w docs/model.md):
  * segment – domena L2 jednej strefy (VLAN); router nie filtruje ruchu wewnątrz strefy,
    więc każde urządzenie segmentu osiąga każde inne;
  * link    – dwukierunkowe połączenie radiowe Zigbee urządzenie ↔ hub;
  * ujście  – zasób Rdzenia (cel ochrony). Ścieżka może do niego prowadzić (wyjątek przepływu
    lub płaska sieć), ale dalej nie propaguje.

Osiągalność = domknięcie przechodnie: komponent spójności (segmenty + linki) plus ujścia,
do których prowadzi dowolna krawędź z komponentu. Ponieważ ujścia nie propagują,
wszystkie węzły komponentu mają ten sam zbiór osiągalny (bez siebie samych).
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Component:
    members: list[str]
    sinks: list[str]

    def reach_of(self, node: str) -> frozenset[str]:
        return frozenset(self.members + self.sinks) - {node}


@dataclass
class ReachGraph:
    nodes: list[str]
    sinks: set[str] = field(default_factory=set)
    segments: list[tuple[str, list[str]]] = field(default_factory=list)  # (nazwa strefy, członkowie)
    links: list[tuple[str, str, str]] = field(default_factory=list)      # (a, b, rodzaj)
    sink_edges: list[tuple[str, str, str]] = field(default_factory=list)  # (źródło, ujście, rodzaj)

    def components(self) -> tuple[dict[str, int], list[Component]]:
        """Przypisanie węzłów (bez ujść) do komponentów i lista komponentów z osiągalnymi ujściami."""
        parent = {n: n for n in self.nodes if n not in self.sinks}

        def find(x: str) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        seg_sinks: list[tuple[str, list[str]]] = []
        for _, members in self.segments:
            free = [m for m in members if m not in self.sinks]
            if not free:
                continue
            r0 = find(free[0])
            for m in free[1:]:
                rm = find(m)
                if rm != r0:
                    parent[rm] = r0
            sinks_in = [m for m in members if m in self.sinks]
            if sinks_in:
                seg_sinks.append((free[0], sinks_in))
        for a, b, _ in self.links:
            if a in parent and b in parent:
                ra, rb = find(a), find(b)
                if ra != rb:
                    parent[rb] = ra

        index: dict[str, int] = {}
        comps: list[Component] = []
        root_idx: dict[str, int] = {}
        for n in self.nodes:
            if n in self.sinks:
                continue
            r = find(n)
            if r not in root_idx:
                root_idx[r] = len(comps)
                comps.append(Component([], []))
            index[n] = root_idx[r]
            comps[root_idx[r]].members.append(n)
        for rep, sinks_in in seg_sinks:
            c = comps[index[rep]]
            c.sinks.extend(s for s in sinks_in if s not in c.sinks)
        for src, sink, _ in self.sink_edges:
            if src in index:
                c = comps[index[src]]
                if sink not in c.sinks:
                    c.sinks.append(sink)
        return index, comps

    def reach(self) -> dict[str, frozenset[str]]:
        """Zbiór węzłów osiągalnych z każdego węzła niebędącego ujściem (bez niego samego)."""
        index, comps = self.components()
        return {n: comps[i].reach_of(n) for n, i in index.items()}

    def sink_paths(self, node: str) -> dict[str, str]:
        """Skąd bierze się osiągalność ujść (zasobów Rdzenia) z węzła – do uzasadnień."""
        index, comps = self.components()
        if node not in index:
            return {}
        comp = comps[index[node]]
        members = set(comp.members)
        out: dict[str, str] = {}
        for zone, seg in self.segments:
            if members.intersection(seg):
                for m in seg:
                    if m in self.sinks:
                        out.setdefault(m, f"wspólna sieć {zone}")
        for src, sink, kind in self.sink_edges:
            if src in members:
                out.setdefault(sink, f"{kind} ({src})")
        return out
