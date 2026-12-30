import { useState, useMemo } from 'react';
import {
  Share2,
  Search,
  Filter,
  List,
  Eye,
  ExternalLink,
  ChevronRight,
  Brain,
  Sparkles,
  Layers,
  X,
  Target,
  FileText,
  User,
  Award,
} from 'lucide-react';
import { useMemory, type MemoryItem } from '../context/MemoryContext';
import { useOpportunities } from '../context/OpportunitiesContext';

interface GraphNode {
  id: string;
  label: string;
  type: 'profile' | 'memory' | 'opportunity' | 'workflow' | 'document';
  x: number;
  y: number;
  category?: string;
  snippet?: string;
  connections: string[];
}

interface GraphEdge {
  from: string;
  to: string;
  label: string;
}

export default function MemoryMapPage() {
  const { memories, workflows } = useMemory();
  const { opportunities } = useOpportunities();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');

  // Build real graph nodes and edges from stored context
  const { nodes, edges } = useMemo(() => {
    const nodeList: GraphNode[] = [];
    const edgeList: GraphEdge[] = [];

    // Central Profile Node
    nodeList.push({
      id: 'node-user',
      label: 'Your Personal Context',
      type: 'profile',
      x: 400,
      y: 260,
      snippet: 'Core builder and researcher profile',
      connections: [],
    });

    // Add Memory Nodes in an orbital ring
    memories.forEach((mem, index) => {
      const angle = (index / Math.max(memories.length, 1)) * 2 * Math.PI;
      const radius = 170;
      const x = 400 + Math.cos(angle) * radius;
      const y = 260 + Math.sin(angle) * radius;

      nodeList.push({
        id: mem.id,
        label: mem.title,
        type: 'memory',
        category: mem.category,
        snippet: mem.content,
        x,
        y,
        connections: mem.connections,
      });

      // Link to central profile
      edgeList.push({
        from: 'node-user',
        to: mem.id,
        label: 'verified fact',
      });

      // Link connections
      mem.connections.forEach((conn) => {
        const foundOpp = opportunities.find((o) =>
          o.title.toLowerCase().includes(conn.toLowerCase())
        );
        if (foundOpp) {
          edgeList.push({
            from: mem.id,
            to: `opp-${foundOpp.id}`,
            label: 'applies to',
          });
        }
      });
    });

    // Add Opportunity Nodes in an outer orbital ring
    opportunities.slice(0, 8).forEach((opp, index) => {
      const angle = (index / Math.max(opportunities.length, 1)) * 2 * Math.PI + 0.3;
      const radius = 280;
      const x = 400 + Math.cos(angle) * radius;
      const y = 260 + Math.sin(angle) * radius;

      const oppNodeId = `opp-${opp.id}`;
      nodeList.push({
        id: oppNodeId,
        label: opp.title,
        type: 'opportunity',
        category: opp.category,
        snippet: opp.description || opp.requirements_summary || 'Tracked pipeline opportunity',
        x,
        y,
        connections: [opp.status],
      });

      edgeList.push({
        from: 'node-user',
        to: oppNodeId,
        label: 'tracked opportunity',
      });
    });

    return { nodes: nodeList, edges: edgeList };
  }, [memories, opportunities]);

  const filteredNodes = useMemo(() => {
    return nodes.filter((n) => {
      const matchesType = selectedType === 'all' || n.type === selectedType;
      const matchesQuery =
        searchQuery.trim() === '' ||
        n.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (n.snippet && n.snippet.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesType && matchesQuery;
    });
  }, [nodes, selectedType, searchQuery]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Filtering & Node Index ── */}
      <div className="w-[340px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Share2 className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Memory Map</h1>
            </div>

            {/* Toggle Graph / List */}
            <div className="flex items-center p-0.5 bg-cream rounded-lg text-slate">
              <button
                onClick={() => setViewMode('graph')}
                title="Graph View"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'graph' ? 'bg-card-white text-burnt-orange shadow-xs' : ''
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                title="List View"
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'list' ? 'bg-card-white text-burnt-orange shadow-xs' : ''
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes and connections..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1 text-[11px] font-medium text-slate overflow-x-auto no-scrollbar">
            {['all', 'memory', 'opportunity', 'profile'].map((type) => (
              <button
                key={type}
                onClick={() => setSelectedType(type)}
                className={`px-2.5 py-1 rounded-md capitalize transition-colors ${
                  selectedType === type
                    ? 'bg-burnt-orange text-white font-semibold'
                    : 'bg-cream hover:text-charcoal'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        {/* Node index list */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredNodes.map((node) => {
            const isSelected = selectedNode?.id === node.id;
            return (
              <div
                key={node.id}
                onClick={() => setSelectedNodeId(node.id)}
                className={`p-3 cursor-pointer text-left transition-colors flex items-center justify-between ${
                  isSelected ? 'bg-burnt-orange/10 border-l-2 border-burnt-orange' : 'hover:bg-cream-fill'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="w-2 h-2 rounded-full bg-burnt-orange/80 flex-shrink-0" />
                    <span className="text-xs font-semibold text-charcoal truncate">
                      {node.label}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate/60 uppercase tracking-wider block">
                    {node.type} {node.category ? `· ${node.category}` : ''}
                  </span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate/40 flex-shrink-0" />
              </div>
            );
          })}
        </div>
      </div>

      {/* ── PANEL 3: Graph Canvas & Detail Drawer ── */}
      <div className="flex-1 flex flex-col h-full bg-cream relative overflow-hidden">
        {viewMode === 'graph' ? (
          <div className="flex-1 w-full h-full relative overflow-auto flex items-center justify-center p-8 select-none">
            {/* SVG Graph Canvas */}
            <svg
              className="w-[840px] h-[560px] bg-card-white/60 border border-card-border rounded-3xl shadow-xs"
              viewBox="0 0 800 520"
            >
              {/* Relationship Lines */}
              {edges.map((edge, i) => {
                const source = nodes.find((n) => n.id === edge.from);
                const target = nodes.find((n) => n.id === edge.to);
                if (!source || !target) return null;

                const isConnectedToSelected =
                  selectedNodeId && (selectedNodeId === edge.from || selectedNodeId === edge.to);

                return (
                  <g key={i}>
                    <line
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      stroke={
                        isConnectedToSelected
                          ? 'var(--color-warm-accent, #D18A45)'
                          : 'var(--color-card-border, #D8DED6)'
                      }
                      strokeWidth={isConnectedToSelected ? 2.5 : 1.2}
                      strokeDasharray={edge.label.includes('opportunity') ? '3 3' : 'none'}
                      className="transition-all duration-200"
                    />
                  </g>
                );
              })}

              {/* Node Circles */}
              {filteredNodes.map((node) => {
                const isSelected = selectedNode?.id === node.id;
                const isCentral = node.type === 'profile';
                const radius = isCentral ? 28 : isSelected ? 22 : 18;

                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer group"
                  >
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={radius}
                      fill={
                        isCentral
                          ? 'var(--color-primary, #0066D6)'
                          : isSelected
                          ? 'var(--color-warm-accent, #D18A45)'
                          : 'var(--color-card-white, #FFFFFF)'
                      }
                      stroke={
                        isSelected
                          ? 'var(--color-charcoal, #0F294A)'
                          : 'var(--color-card-border, #D8DED6)'
                      }
                      strokeWidth={isSelected ? 2 : 1.5}
                      className="transition-all duration-200 hover:scale-110"
                    />
                    <text
                      x={node.x}
                      y={node.y + radius + 14}
                      textAnchor="middle"
                      className={`text-[10px] font-semibold select-none ${
                        isSelected ? 'fill-burnt-orange font-bold' : 'fill-charcoal'
                      }`}
                    >
                      {node.label.length > 20 ? `${node.label.slice(0, 18)}...` : node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          /* Accessible List View */
          <div className="flex-1 overflow-y-auto p-8 max-w-3xl">
            <h2 className="text-base font-bold text-charcoal mb-4">
              All Relationship Connections ({filteredNodes.length})
            </h2>
            <div className="space-y-3">
              {filteredNodes.map((node) => (
                <div
                  key={node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  className="p-4 bg-card-white border border-card-border rounded-xl cursor-pointer hover:border-burnt-orange transition-colors"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-charcoal">{node.label}</span>
                    <span className="text-xs uppercase font-medium text-slate/70">{node.type}</span>
                  </div>
                  <p className="text-xs text-slate leading-relaxed mb-2">{node.snippet}</p>
                  {node.connections.length > 0 && (
                    <div className="flex items-center gap-1.5 text-[11px] text-burnt-orange font-medium">
                      <span>Connections:</span>
                      <span>{node.connections.join(', ')}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Selected Node Details Drawer */}
        {selectedNode && (
          <div className="absolute right-6 top-6 bottom-6 w-80 bg-card-white border border-card-border rounded-2xl shadow-xl p-5 flex flex-col z-20 animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-card-border mb-3">
              <span className="text-[10px] font-bold text-slate uppercase tracking-wider">
                {selectedNode.type}
              </span>
              <button
                onClick={() => setSelectedNodeId(null)}
                className="p-1 rounded-md text-slate hover:text-charcoal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <h3 className="text-base font-bold text-charcoal mb-2">{selectedNode.label}</h3>
            <p className="text-xs text-slate leading-relaxed mb-4">{selectedNode.snippet}</p>

            <div className="space-y-3 pt-3 border-t border-card-border text-xs">
              <div>
                <span className="text-slate block mb-1 font-medium">Relationships in Graph:</span>
                <div className="space-y-1">
                  {edges
                    .filter((e) => e.from === selectedNode.id || e.to === selectedNode.id)
                    .map((edge, idx) => (
                      <div
                        key={idx}
                        className="p-2 bg-cream rounded-lg text-[11px] flex items-center justify-between"
                      >
                        <span className="text-charcoal font-medium">
                          {edge.from === selectedNode.id
                            ? nodes.find((n) => n.id === edge.to)?.label
                            : nodes.find((n) => n.id === edge.from)?.label}
                        </span>
                        <span className="text-burnt-orange font-medium">{edge.label}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
