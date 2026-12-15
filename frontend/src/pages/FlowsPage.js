import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, addEdge, useNodesState, useEdgesState, useReactFlow, MarkerType, useNodesInitialized,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Empty, Pill } from '../components/bits';
import { Switch } from '../components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { ClaudeIcon } from '../components/BrandMark';
import {
  Plus, Play, Check, X, Plug, Clock, ListChecks, NotePencil, Megaphone, Lightning, GitBranch, Trash2, History,
} from '../lib/icons';

/* Flows: drag blocks onto the canvas and pull wires between them — your own automations on Koodh's platforms. */
export const BLOCKS = {
  trigger: { label: 'Start', icon: Lightning, color: '#7380b6', hint: 'When the flow starts' },
  mcp_tool: { label: 'Connector tool', icon: Plug, color: '#0ea5e9', hint: 'A tool of Clara, VDC, …' },
  ai: { label: 'Ask Claude', icon: ClaudeIcon, color: '#f1ece4', hint: 'Write, sum up, decide' },
  condition: { label: 'Condition', icon: GitBranch, color: '#f59e0b', hint: 'Yes or no' },
  wait: { label: 'Wait', icon: Clock, color: '#64748b', hint: 'A number of minutes' },
  task: { label: 'Task', icon: ListChecks, color: '#10b981', hint: 'For a colleague' },
  note: { label: 'Ticket note', icon: NotePencil, color: '#14b8a6', hint: 'Internal, on the ticket' },
  notify: { label: 'Message', icon: Megaphone, color: '#ec4899', hint: 'To a colleague in Noxdock' },
};
const EVENTS = { manual: 'By hand (Run)', schedule: 'On a schedule', ticket_created: 'A new ticket', customer_created: 'A new customer', invoice_late: 'An invoice is late' };
const OPS = { equals: 'equals', not_equals: 'is not', contains: 'contains', greater: 'is more than', less: 'is less than', empty: 'is empty', not_empty: 'is not empty' };
const EVENT_VARS = {
  manual: ['trigger.by', 'trigger.input'],
  schedule: ['trigger.at'],
  ticket_created: ['trigger.ticket.number', 'trigger.ticket.subject', 'trigger.text', 'trigger.ticket.customer_name', 'trigger.ticket.customer_email', 'trigger.ticket.tenant_id', 'trigger.ticket.tenant_name', 'trigger.ticket.platform', 'trigger.ticket.category_name'],
  customer_created: ['trigger.customer.name', 'trigger.customer.email', 'trigger.customer.vat', 'trigger.customer.odoo_partner_id', 'trigger.by'],
  invoice_late: ['trigger.customer.name', 'trigger.customer.email', 'trigger.invoice.number', 'trigger.invoice.due', 'trigger.invoice.open', 'trigger.days_late', 'trigger.late_total'],
};
const keyOf = (n) => String(n.data?.label || n.id).trim().toLowerCase().replace(/[^\w-]/g, '_').slice(0, 40) || n.id;

function summary(n) {
  const d = n.data || {};
  switch (n.type) {
    case 'trigger': return d.event === 'schedule' ? (d.every === 'minutes' ? `Every ${d.minutes || 60} min` : `${d.every === 'weekly' ? 'Weekly' : 'Daily'} at ${d.time || '08:00'}`) : EVENTS[d.event || 'manual'];
    case 'mcp_tool': return d.tool ? `${d.connector_name || ''} · ${d.tool}` : 'Pick a tool';
    case 'ai': return d.prompt ? d.prompt.slice(0, 60) : 'Write the question';
    case 'condition': return d.left ? `${d.left} ${OPS[d.op || 'equals']} ${d.right || ''}` : 'Set the comparison';
    case 'wait': return `${d.minutes || 5} minutes`;
    case 'task': return d.title || 'Title of the task';
    case 'note': return d.text ? d.text.slice(0, 60) : 'Text of the note';
    case 'notify': return d.text ? d.text.slice(0, 60) : 'The message';
    default: return '';
  }
}

function Block({ id, type, data, selected }) {
  const b = BLOCKS[type] || BLOCKS.task;
  const Icon = b.icon;
  const outs = type === 'condition' ? [['yes', 'Yes', '#10b981'], ['no', 'No', '#ef4444']] : ['mcp_tool', 'ai'].includes(type) ? [['out', 'Next', '#7380b6'], ['error', 'On error', '#ef4444']] : null;
  return (
    <div className={`relative w-[230px] rounded-[20px] bg-white shadow-[0_10px_30px_-12px_rgba(15,23,42,0.35)] border ${selected ? 'border-[#7380b6] ring-2 ring-[#7380b6]/30' : 'border-zinc-200'}`} data-testid={`block-${id}`}>
      {type !== 'trigger' && <Handle type="target" position={Position.Left} style={{ top: 28 }} className="!w-3.5 !h-3.5 !bg-white !border-2 !border-zinc-400" />}
      <div className="flex items-center gap-2.5 px-3.5 pt-3 h-[44px]">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0" style={{ background: b.color }}><Icon className="w-4 h-4" /></span>
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-zinc-900 truncate">{data?.label || b.label}</p>
          <p className="text-[10.5px] text-zinc-400 truncate">{data?.label ? b.label : type === 'trigger' ? 'Trigger' : 'No name yet'}</p>
        </div>
      </div>
      <p className="px-3.5 pt-1.5 pb-2.5 text-[11.5px] text-zinc-600 line-clamp-2 min-h-[38px]">{summary({ type, data })}</p>
      {outs ? (
        <div className="border-t border-zinc-100 py-1">
          {outs.map(([h, label, color]) => (
            <div key={h} className="relative h-[24px] flex items-center justify-end pr-4 text-[10.5px] font-medium" style={{ color }}>
              {label}
              <Handle type="source" id={h} position={Position.Right} style={{ top: '50%', background: color }} className="!w-3.5 !h-3.5 !border-2 !border-white" />
            </div>
          ))}
        </div>
      ) : <Handle type="source" id="out" position={Position.Right} style={{ top: 28, background: '#7380b6' }} className="!w-3.5 !h-3.5 !border-2 !border-white" />}
    </div>
  );
}
const nodeTypes = Object.fromEntries(Object.keys(BLOCKS).map((k) => [k, Block]));

function Vars({ nodes, edges, selectedId, onPick }) {
  // what came before the selected block
  const before = useMemo(() => {
    const prev = new Set();
    const walk = (id) => edges.filter((e) => e.target === id).forEach((e) => { if (!prev.has(e.source)) { prev.add(e.source); walk(e.source); } });
    walk(selectedId);
    return nodes.filter((n) => prev.has(n.id));
  }, [nodes, edges, selectedId]);
  const trig = nodes.find((n) => n.type === 'trigger');
  const list = [...(EVENT_VARS[trig?.data?.event || 'manual'] || [])];
  before.filter((n) => n.type !== 'trigger').forEach((n) => {
    const k = keyOf(n);
    if (n.type === 'mcp_tool') list.push(`steps.${k}.text`, `steps.${k}.data`);
    else if (n.type === 'ai') list.push(`steps.${k}.text`);
    else if (n.type === 'condition') list.push(`steps.${k}.result`);
    else if (n.type === 'task') list.push(`steps.${k}.task_id`);
  });
  if (!list.length) return null;
  return (
    <div className="mt-3">
      <p className="text-[11px] font-medium text-zinc-400 mb-1">Use in a field (click to copy)</p>
      <div className="flex flex-wrap gap-1">
        {list.map((v) => <button key={v} type="button" onClick={() => onPick(`{{${v}}}`)} className="px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-[#7380b6]/15 text-[10.5px] font-mono text-zinc-600">{`{{${v}}}`}</button>)}
      </div>
    </div>
  );
}

function Inspector({ node, setData, connectors, staff, categories, nodes, edges, onRemove }) {
  if (!node) return <div className="p-4 text-[12.5px] text-zinc-400">Click a block to set it up. Drag from a dot on the right of a block to the left of another to connect them.</div>;
  const d = node.data || {};
  const set = (patch) => setData(node.id, { ...d, ...patch });
  const b = BLOCKS[node.type];
  const pick = (v) => { navigator.clipboard?.writeText(v); toast(`${v} copied — paste it in a field`); };
  const con = connectors.find((c) => c.id === d.connector_id);
  const tool = (con?.tools || []).find((t) => t.name === d.tool);
  const props = tool?.input_schema?.properties || {};
  const lbl = (t) => <span className="block text-[11.5px] font-medium text-zinc-500 mb-1 mt-3">{t}</span>;
  return (
    <div className="p-4 overflow-y-auto" data-testid="inspector">
      <div className="flex items-center gap-2"><span className="w-7 h-7 rounded-lg flex items-center justify-center text-white" style={{ background: b.color }}><b.icon className="w-3.5 h-3.5" /></span>
        <p className="text-[14px] font-semibold text-zinc-900 flex-1">{b.label}</p>
        {node.type !== 'trigger' && <button type="button" onClick={onRemove} className="text-zinc-400 hover:text-red-600" title="Remove block"><Trash2 className="w-4 h-4" /></button>}</div>
      {node.type !== 'trigger' && <>{lbl('Name (to use its result: {{steps.name…}})')}<input className={field} value={d.label || ''} onChange={(e) => set({ label: e.target.value })} placeholder={node.id} /></>}
      {node.type === 'trigger' && <>
        {lbl('Starts on')}
        <Select value={d.event || 'manual'} onValueChange={(v) => set({ event: v })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="trigger-event"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(EVENTS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
        </Select>
        {d.event === 'schedule' && <>
          {lbl('How often')}
          <Select value={d.every || 'daily'} onValueChange={(v) => set({ every: v })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="minutes">Every … minutes</SelectItem><SelectItem value="daily">Every day</SelectItem><SelectItem value="weekly">Every week</SelectItem></SelectContent>
          </Select>
          {d.every === 'minutes' ? <input type="number" min={5} max={1440} className={`${field} mt-2`} value={d.minutes || 60} onChange={(e) => set({ minutes: Number(e.target.value) })} />
            : <input type="time" className={`${field} mt-2`} value={d.time || '08:00'} onChange={(e) => set({ time: e.target.value })} />}
          {d.every === 'weekly' && <Select value={String(d.weekday ?? 0)} onValueChange={(v) => set({ weekday: Number(v) })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px] mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((x, i) => <SelectItem key={x} value={String(i)}>{x}</SelectItem>)}</SelectContent>
          </Select>}
        </>}
        {d.event === 'ticket_created' && <>{lbl('Only for category (optional)')}
          <Select value={d.category_id || 'all'} onValueChange={(v) => set({ category_id: v === 'all' ? null : v })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Every ticket</SelectItem>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select></>}
      </>}
      {node.type === 'mcp_tool' && <>
        {lbl('Connector')}
        <Select value={d.connector_id || ''} onValueChange={(v) => set({ connector_id: v, connector_name: connectors.find((c) => c.id === v)?.name, tool: '', args: {} })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue placeholder="Pick a connector" /></SelectTrigger>
          <SelectContent>{connectors.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
        {con && <>{lbl('Tool')}
          <Select value={d.tool || ''} onValueChange={(v) => set({ tool: v, args: {} })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="tool-pick"><SelectValue placeholder="Pick a tool" /></SelectTrigger>
            <SelectContent>{con.tools.map((t) => <SelectItem key={t.name} value={t.name} disabled={t.policy === 'off'}>{t.name} · {t.policy === 'auto' ? 'runs by itself' : t.policy === 'ask' ? 'asks an admin' : 'switched off'}</SelectItem>)}</SelectContent>
          </Select></>}
        {tool && <p className="mt-1.5 text-[11.5px] text-zinc-500">{tool.description}</p>}
        {tool && Object.keys(props).length > 0 && Object.entries(props).map(([k, p]) => (
          <div key={k}>{lbl(`${k}${(tool.input_schema.required || []).includes(k) ? ' *' : ''}`)}
            <input className={field} value={typeof d.args?.[k] === 'string' ? d.args[k] : d.args?.[k] != null ? JSON.stringify(d.args[k]) : ''} placeholder={p.description || p.type || ''}
              onChange={(e) => set({ args: { ...(d.args || {}), [k]: e.target.value } })} /></div>
        ))}
        {tool && !Object.keys(props).length && <>{lbl('Input (JSON)')}<textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[12px] font-mono" rows={4} defaultValue={JSON.stringify(d.args || {}, null, 1)}
          onBlur={(e) => { try { set({ args: JSON.parse(e.target.value || '{}') }); } catch { toast.error('That is not valid JSON'); } }} /></>}
      </>}
      {node.type === 'ai' && <>{lbl('Question for Claude')}<textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={6} value={d.prompt || ''} onChange={(e) => set({ prompt: e.target.value })}
        placeholder="Sum up this ticket in one sentence: {{trigger.text}}" /></>}
      {node.type === 'condition' && <>
        {lbl('Value')}<input className={field} value={d.left || ''} onChange={(e) => set({ left: e.target.value })} placeholder="{{steps.backup.data.ok}}" />
        <Select value={d.op || 'equals'} onValueChange={(v) => set({ op: v })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px] mt-2"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(OPS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
        </Select>
        {!['empty', 'not_empty'].includes(d.op) && <input className={`${field} mt-2`} value={d.right || ''} onChange={(e) => set({ right: e.target.value })} placeholder="false" />}
        <p className="mt-2 text-[11.5px] text-zinc-500">Green wire: yes · red wire: no.</p>
      </>}
      {node.type === 'wait' && <>{lbl('Minutes (up to 1440)')}<input type="number" min={1} max={1440} className={field} value={d.minutes || 5} onChange={(e) => set({ minutes: Number(e.target.value) })} /></>}
      {node.type === 'task' && <>
        {lbl('Title')}<input className={field} value={d.title || ''} onChange={(e) => set({ title: e.target.value })} placeholder="Back-up of {{trigger.ticket.tenant_name}} failed" />
        {lbl('Notes')}<textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={3} value={d.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        {lbl('For')}<Select value={d.assignee_id || 'none'} onValueChange={(v) => set({ assignee_id: v === 'none' ? null : v })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">The category's person / nobody</SelectItem>{staff.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select>
        {lbl('Category')}<Select value={d.category_id || 'none'} onValueChange={(v) => set({ category_id: v === 'none' ? null : v })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="none">None</SelectItem>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
      </>}
      {node.type === 'note' && <>{lbl('Internal note (on the ticket that started the flow)')}<textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={4} value={d.text || ''} onChange={(e) => set({ text: e.target.value })} /></>}
      {node.type === 'notify' && <>
        {lbl('To')}<Select value={d.staff_id || 'all'} onValueChange={(v) => set({ staff_id: v === 'all' ? null : v })}>
          <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Everyone in Noxdock</SelectItem>{staff.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent></Select>
        {lbl('Message')}<textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={3} value={d.text || ''} onChange={(e) => set({ text: e.target.value })} />
      </>}
      <Vars nodes={nodes} edges={edges} selectedId={node.id} onPick={pick} />
    </div>
  );
}

const toRF = (f) => ({
  nodes: (f.nodes || []).map((n) => ({ id: n.id, type: n.type, position: n.position || { x: 0, y: 0 }, data: n.data || {} })),
  edges: (f.edges || []).map((e) => ({ ...e, ...edgeStyle(e.sourceHandle) })),
});
function edgeStyle(h) {
  const color = h === 'yes' ? '#10b981' : h === 'no' || h === 'error' ? '#ef4444' : '#7380b6';
  return { type: 'smoothstep', animated: false, style: { stroke: color, strokeWidth: 2.2 }, markerEnd: { type: MarkerType.ArrowClosed, color } };
}

function Editor({ flowId, isAdmin, onSaved }) {
  const rf = useReactFlow();
  const wrap = useRef(null);
  const [flow, setFlow] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [sel, setSel] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [connectors, setConnectors] = useState([]);
  const [staff, setStaff] = useState([]);
  const [categories, setCategories] = useState([]);
  const [runsOpen, setRunsOpen] = useState(false);
  const ready = useNodesInitialized();
  const fitted = useRef(false);
  useEffect(() => {
    if (ready && nodes.length && !fitted.current) { fitted.current = true; rf.fitView({ padding: 0.08, maxZoom: 1 }); }
  }, [ready, nodes.length, rf]);
  useEffect(() => {
    api.get(`/flows/${flowId}`).then(({ data }) => { setFlow(data); const g = toRF(data); setNodes(g.nodes); setEdges(g.edges); setDirty(false); setSel(null); fitted.current = false; }).catch((e) => toast.error(errText(e)));
    api.get('/connectors').then(({ data }) => setConnectors(data.connectors.filter((c) => c.enabled))).catch(() => {});
    api.get('/staff').then(({ data }) => setStaff(data.staff.filter((x) => !x.disabled))).catch(() => {});
    api.get('/categories').then(({ data }) => setCategories(data.categories)).catch(() => {});
  }, [flowId]); // eslint-disable-line react-hooks/exhaustive-deps
  const onConnect = useCallback((p) => { setEdges((es) => addEdge({ ...p, id: `e${Date.now()}`, ...edgeStyle(p.sourceHandle) }, es)); setDirty(true); }, [setEdges]);
  const setData = (id, data) => { setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data } : n))); setDirty(true); };
  const onDrop = (e) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/noxdock-block');
    if (!BLOCKS[type] || type === 'trigger') return;
    const position = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const id = `${type}-${Math.random().toString(36).slice(2, 7)}`;
    setNodes((ns) => [...ns, { id, type, position, data: {} }]);
    setSel(id); setDirty(true);
  };
  const save = async (patch = {}) => {
    try {
      const body = { name: flow.name, enabled: flow.enabled, ...patch, nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position, data })),
        edges: edges.map(({ id, source, sourceHandle, target }) => ({ id, source, sourceHandle: sourceHandle || 'out', target })) };
      const { data } = await api.put(`/flows/${flowId}`, body);
      setFlow(data); setDirty(false); toast.success('Saved'); onSaved?.();
      return true;
    } catch (e) { toast.error(errText(e)); return false; }
  };
  const run = async () => {
    if (dirty && !(await save())) return;
    try { await api.post(`/flows/${flowId}/run`, { input: {} }); toast.success('Started'); setRunsOpen(true); } catch (e) { toast.error(errText(e)); }
  };
  if (!flow) return <div className={`${card} h-[70vh] clara-skel`} />;
  const selected = nodes.find((n) => n.id === sel);
  return (
    <div className={`${card} p-0 overflow-hidden`} data-testid="flow-editor">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-100 flex-wrap">
        <input className="text-[16px] font-semibold text-zinc-900 bg-transparent outline-none min-w-[200px] flex-1" value={flow.name} readOnly={!isAdmin}
          onChange={(e) => { setFlow({ ...flow, name: e.target.value }); setDirty(true); }} data-testid="flow-name" />
        {flow.last_run && <span className="text-[11.5px] text-zinc-400">Last run {ago(flow.last_run.at)} · {flow.last_run.status}</span>}
        <label className="flex items-center gap-2 text-[12.5px] text-zinc-600"><Switch checked={!!flow.enabled} disabled={!isAdmin} onCheckedChange={(v) => save({ enabled: v })} data-testid="flow-on" />{flow.enabled ? 'On' : 'Off'}</label>
        <button type="button" className={softBtn} onClick={() => setRunsOpen(!runsOpen)}><History className="w-4 h-4" />Runs</button>
        <button type="button" className={softBtn} onClick={run} data-testid="flow-run"><Play className="w-4 h-4" />Run</button>
        {isAdmin && <button type="button" className={primary} disabled={!dirty} onClick={() => save()} data-testid="flow-save"><Check className="w-4 h-4" />{dirty ? 'Save' : 'Saved'}</button>}
      </div>
      <div className="grid grid-cols-[170px_minmax(0,1fr)_280px] h-[calc(100vh-330px)] min-h-[520px]">
        <div className="border-r border-zinc-100 p-3 overflow-y-auto bg-zinc-50/60">
          <p className="text-[11px] font-medium text-zinc-400 mb-2 px-1">Drag onto the canvas</p>
          {Object.entries(BLOCKS).filter(([k]) => k !== 'trigger').map(([k, b]) => (
            <div key={k} draggable={isAdmin} onDragStart={(e) => { e.dataTransfer.setData('application/noxdock-block', k); e.dataTransfer.effectAllowed = 'move'; }}
              className={`mb-2 flex items-center gap-2.5 rounded-2xl bg-white border border-zinc-200 px-2.5 py-2 ${isAdmin ? 'cursor-grab active:cursor-grabbing hover:border-[#7380b6]' : 'opacity-60'}`} data-testid={`palette-${k}`}>
              <span className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0" style={{ background: b.color }}><b.icon className="w-3.5 h-3.5" /></span>
              <span className="min-w-0"><span className="block text-[12px] font-medium text-zinc-800">{b.label}</span><span className="block text-[10.5px] text-zinc-400 truncate">{b.hint}</span></span>
            </div>
          ))}
        </div>
        <div ref={wrap} className="relative nx-flow" onDrop={onDrop} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={(c) => { onNodesChange(c); if (c.some((x) => x.type === 'position' || x.type === 'remove')) setDirty(true); }}
            onEdgesChange={(c) => { onEdgesChange(c); if (c.some((x) => x.type === 'remove')) setDirty(true); }} onConnect={onConnect}
            onNodeClick={(_, n) => setSel(n.id)} onPaneClick={() => setSel(null)} nodesDraggable={isAdmin} nodesConnectable={isAdmin} elementsSelectable
            deleteKeyCode={isAdmin ? ['Backspace', 'Delete'] : null} proOptions={{ hideAttribution: true }} fitView fitViewOptions={{ padding: 0.12, maxZoom: 1 }} minZoom={0.3} snapToGrid snapGrid={[16, 16]}>
            <Background gap={16} size={1.2} color="#d4d4d8" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={(n) => BLOCKS[n.type]?.color || '#7380b6'} />
          </ReactFlow>
          {runsOpen && <RunsPanel flowId={flowId} onClose={() => setRunsOpen(false)} isAdmin={isAdmin} />}
        </div>
        <div className="border-l border-zinc-100 overflow-y-auto">
          <Inspector node={selected} setData={setData} connectors={connectors} staff={staff} categories={categories} nodes={nodes} edges={edges}
            onRemove={() => { setNodes((ns) => ns.filter((n) => n.id !== sel)); setEdges((es) => es.filter((e) => e.source !== sel && e.target !== sel)); setSel(null); setDirty(true); }} />
        </div>
      </div>
    </div>
  );
}

const RUN_TONE = { running: 'blue', waiting: 'zinc', waiting_approval: 'amber', done: 'green', failed: 'red', stopped: 'zinc' };
function RunsPanel({ flowId, onClose, isAdmin }) {
  const [runs, setRuns] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api.get('/flow-runs', { params: { flow: flowId } }).then(({ data }) => { setRuns(data.runs); }).catch(() => {}), [flowId]);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'flow.run' || m.t === 'flow.approval') load(); }, [load]));
  const run = runs?.find((r) => r.id === open) || runs?.[0];
  const decide = async (approve) => { try { await api.post(`/flow-runs/${run.id}/decide`, { approve }); load(); } catch (e) { toast.error(errText(e)); } };
  return (
    <div className="absolute inset-y-3 right-3 w-[380px] rounded-[22px] bg-white shadow-2xl border border-zinc-200 flex flex-col z-10" data-testid="flow-runs">
      <div className="flex items-center px-4 py-3 border-b border-zinc-100"><p className="text-[14px] font-semibold flex-1">Runs</p><button type="button" onClick={onClose} className="text-zinc-400"><X className="w-4 h-4" /></button></div>
      <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-zinc-100">
        {(runs || []).slice(0, 12).map((r) => <button key={r.id} type="button" onClick={() => setOpen(r.id)} className={`shrink-0 h-7 px-2.5 rounded-full text-[11px] ${run?.id === r.id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}>{ago(r.created_at)}</button>)}
      </div>
      {!run ? <p className="p-4 text-[12.5px] text-zinc-400">No runs yet.</p> : (
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          <p className="text-[12px] text-zinc-500 mb-1"><Pill tone={RUN_TONE[run.status]}>{run.status.replace('_', ' ')}</Pill> by {run.by} · {run.steps} steps</p>
          {run.log.map((e, i) => (
            <div key={i} className={`rounded-xl px-3 py-2 text-[12px] ${e.is_error ? 'bg-red-50' : e.kind === 'ask' ? 'bg-amber-50' : 'bg-zinc-50'}`}>
              <p className="text-[10.5px] text-zinc-400">{ago(e.at)} · {e.kind}{e.by ? ` · ${e.by}` : ''}</p>
              {e.text && <p className="whitespace-pre-wrap break-words text-zinc-700">{e.text}</p>}
              {e.input && <pre className="text-[10.5px] font-mono whitespace-pre-wrap break-all text-zinc-500">{e.input}</pre>}
            </div>
          ))}
          {run.status === 'waiting_approval' && (isAdmin ? (
            <div className="flex gap-2 pt-1"><button type="button" className={softBtn} onClick={() => decide(false)}><X className="w-4 h-4" />Refuse</button>
              <button type="button" className={primary} onClick={() => decide(true)} data-testid="flow-approve"><Check className="w-4 h-4" />Allow once</button></div>
          ) : <p className="text-[12px] text-zinc-400">An admin decides.</p>)}
          {['running', 'waiting', 'waiting_approval'].includes(run.status) && <button type="button" className="text-[12px] text-red-600 hover:underline" onClick={() => api.post(`/flow-runs/${run.id}/stop`).then(load)}>Stop this run</button>}
        </div>
      )}
    </div>
  );
}

export default function FlowsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { staff } = useAuth();
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const [flows, setFlows] = useState(null);
  const load = useCallback(() => api.get('/flows').then(({ data }) => setFlows(data.flows)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    try { const { data } = await api.post('/flows', { name: 'New flow', enabled: false, nodes: [], edges: [] }); await load(); navigate(`/flows/${data.id}`); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div data-testid="flows-page">
      <PageHeader title="Flows" subtitle="Your own automations: drag blocks, pull wires. Connector tools follow their Off / Ask / Auto setting."
        actions={isAdmin && <button type="button" className={primary} onClick={add} data-testid="flow-new"><Plus className="w-4 h-4" />Flow</button>} />
      <div className="flex gap-2 mb-4 flex-wrap">
        {!flows ? null : flows.filter((f) => !f.archived).length === 0 ? null : flows.filter((f) => !f.archived).map((f) => (
          <button key={f.id} type="button" onClick={() => navigate(`/flows/${f.id}`)} className={`h-10 px-4 rounded-full text-[13px] inline-flex items-center gap-2 ${f.id === id ? 'bg-zinc-900 text-white' : 'bg-white clara-soft text-zinc-700 hover:bg-zinc-50'}`}>
            <span className={`w-2 h-2 rounded-full ${f.enabled ? 'bg-emerald-500' : 'bg-zinc-300'}`} />{f.name}
            <span className={`text-[11px] ${f.id === id ? 'text-white/60' : 'text-zinc-400'}`}>{EVENTS[f.trigger?.event] || ''}</span>
          </button>
        ))}
      </div>
      {id ? <ReactFlowProvider><Editor key={id} flowId={id} isAdmin={isAdmin} onSaved={load} /></ReactFlowProvider>
        : <div className={card}>{flows && flows.length === 0 ? <Empty icon={GitBranch} title="No flows yet — make one and drag your first blocks." /> : <p className="text-[13px] text-zinc-400 py-6 text-center">Pick a flow above.</p>}</div>}
    </div>
  );
}
