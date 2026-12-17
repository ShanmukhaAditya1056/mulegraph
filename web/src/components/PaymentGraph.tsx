import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CytoscapeComponent from 'react-cytoscapejs';
import type { Core, StylesheetJson } from 'cytoscape';
import { Box, Typography, alpha } from '@mui/material';
import { useReducedMotion } from 'motion/react';
import { tokens, fonts, monoText } from '../theme';
import { exposeCy } from '../lib/qa';
import { preparePaymentGraph, formatINR, type Tier } from './paymentGraphData';

/**
 * The payment network as one account's investigator sees it: who paid in (left), who was paid
 * (right), how much (line width), and which money passed through a flagged mule (moving red dashes).
 * Hovering an account shows only its own payments, with amounts, and a summary tooltip.
 */

const TIER_NAME: Record<Tier, string> = { mule: 'Flagged mule', suspect: 'Suspected cash-out', normal: 'Account' };

const buildStyle = (animated: boolean) =>
  [
    {
      selector: 'node',
      style: {
        width: 'data(size)',
        height: 'data(size)',
        'background-color': tokens.sheet,
        'border-width': 1.5,
        'border-color': tokens.ink,
        label: '',
        color: tokens.ink,
        'font-family': fonts.mono,
        'font-size': 10,
        'text-valign': 'bottom',
        'text-margin-y': 5,
        'text-background-color': tokens.sheet,
        'text-background-opacity': 0.9,
        'text-background-padding': 2,
        'transition-property': 'opacity',
        'transition-duration': 0.15,
      },
    },
    { selector: 'node.labelled, node.show-label', style: { label: 'data(label)' } },
    { selector: 'node.side-left', style: { 'text-halign': 'left', 'text-valign': 'center', 'text-margin-x': -6, 'text-margin-y': 0 } },
    { selector: 'node.side-right', style: { 'text-halign': 'right', 'text-valign': 'center', 'text-margin-x': 6, 'text-margin-y': 0 } },
    { selector: 'node.tier-suspect', style: { 'background-color': tokens.ochre, 'border-color': tokens.ochre } },
    {
      selector: 'node.tier-mule',
      style: { 'background-color': tokens.seal, 'border-color': tokens.seal, 'underlay-color': tokens.seal, 'underlay-opacity': 0.14, 'underlay-padding': 8, 'underlay-shape': 'ellipse' },
    },
    { selector: 'node.focus', style: { 'border-color': tokens.thread, 'border-width': 4, 'font-weight': 600 } },
    { selector: 'node:selected', style: { 'border-color': tokens.thread, 'border-width': 4 } },
    {
      selector: 'edge',
      style: {
        width: 'mapData(w, 0, 1, 1.2, 8)',
        'line-color': tokens.edge,
        'target-arrow-color': tokens.edge,
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.6,
        'curve-style': 'bezier',
        opacity: 0.75,
        'transition-property': 'opacity',
        'transition-duration': 0.15,
      },
    },
    {
      selector: 'edge.flow',
      style: {
        'line-color': tokens.seal,
        'target-arrow-color': tokens.seal,
        opacity: 0.85,
        ...(animated ? { 'line-style': 'dashed', 'line-dash-pattern': [8, 4] } : {}),
      },
    },
    {
      selector: 'edge.show-amount',
      style: {
        label: 'data(amountLabel)',
        'font-family': fonts.mono,
        'font-size': 10,
        color: tokens.ink,
        'text-background-color': tokens.sheet,
        'text-background-opacity': 1,
        'text-background-padding': 2,
        'text-rotation': 'autorotate',
        opacity: 1,
      },
    },
    { selector: '.dim', style: { opacity: 0.1 } },
  ] as unknown as StylesheetJson;

type Hover =
  | { kind: 'node'; x: number; y: number; w: number; h: number; label: string; tier: Tier; focus: boolean; moneyIn: number; moneyOut: number; payers: number; payees: number }
  | { kind: 'edge'; x: number; y: number; w: number; h: number; from: string; to: string; amount: number; flow: boolean };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const Swatch: React.FC<{ children: React.ReactNode; label: string }> = ({ children, label }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
    <svg width={26} height={14} aria-hidden>{children}</svg>
    <Typography variant="caption" sx={{ color: tokens.ink, whiteSpace: 'nowrap' }}>{label}</Typography>
  </Box>
);

const PaymentGraph: React.FC<{
  elements: any[];
  /** Name under which QA builds expose the instance as window.__mgCy[qaKey]. */
  qaKey?: string;
  onReady?: (cy: Core) => void;
  onNodeTap?: (id: string) => void;
  /** false: a fixed picture (no pan, zoom or drag); hover still works. */
  interactive?: boolean;
  legend?: boolean;
}> = ({ elements, qaKey, onReady, onNodeTap, interactive = true, legend = true }) => {
  const reduced = !!useReducedMotion();
  const prepared = useMemo(() => preparePaymentGraph(elements), [elements]);
  const stylesheet = useMemo(() => buildStyle(!reduced), [reduced]);
  const layout = useMemo(
    () => (prepared.positioned ? { name: 'preset', fit: true, padding: 48 } : { name: 'cose', fit: true, padding: 40, nodeRepulsion: 400000, idealEdgeLength: 90, animate: false }),
    [prepared.positioned],
  );

  const cyRef = useRef<Core | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  // Latest props for the handlers registered once per Cytoscape instance.
  const latest = useRef({ onNodeTap, onReady, reduced });
  useEffect(() => {
    latest.current = { onNodeTap, onReady, reduced };
  });

  // Re-run the layout when the data changes (a new search) on the same instance.
  useEffect(() => {
    cyRef.current?.layout(layout).run();
  }, [prepared, layout]);

  const attach = useCallback(
    (cy: Core) => {
      if (cyRef.current === cy) return;
      cyRef.current = cy;
      if (qaKey) exposeCy(qaKey, cy);
      latest.current.onReady?.(cy);
      if (!interactive) {
        cy.userPanningEnabled(false);
        cy.userZoomingEnabled(false);
        cy.boxSelectionEnabled(false);
        cy.autoungrabify(true);
      }

      cy.on('tap', 'node', (e) => latest.current.onNodeTap?.(e.target.id()));

      cy.on('mouseover', 'node', (e) => {
        const n = e.target;
        cy.batch(() => {
          cy.elements().addClass('dim');
          n.closedNeighborhood().removeClass('dim');
          n.closedNeighborhood().nodes().addClass('show-label');
          n.connectedEdges().addClass('show-amount');
        });
        const p = n.renderedPosition();
        const d = n.data();
        setHover({ kind: 'node', x: p.x, y: p.y, w: cy.width(), h: cy.height(), label: d.label ?? d.id, tier: d.tier, focus: d.focus, moneyIn: d.moneyIn, moneyOut: d.moneyOut, payers: d.payers, payees: d.payees });
      });
      cy.on('mouseover', 'edge', (e) => {
        const edge = e.target;
        edge.addClass('show-amount');
        const p = edge.renderedMidpoint();
        setHover({ kind: 'edge', x: p.x, y: p.y, w: cy.width(), h: cy.height(), from: edge.source().data('label'), to: edge.target().data('label'), amount: edge.data('value'), flow: edge.hasClass('flow') });
      });
      const clear = () => {
        cy.batch(() => cy.elements().removeClass('dim show-label show-amount'));
        setHover(null);
      };
      cy.on('mouseout', 'node, edge', clear);
      cy.on('pan zoom drag', () => setHover(null));

      // Fitting a big graph into a small box zooms out; keep labels about 10px on screen anyway.
      const keepLabelsReadable = () => {
        const size = Math.min(28, 10 / Math.max(cy.zoom(), 0.01));
        cy.batch(() => cy.elements().style({ 'font-size': size, 'text-background-padding': size / 5 }));
      };
      cy.on('zoom layoutstop', keepLabelsReadable);
      keepLabelsReadable();

      // Money moving along every payment that passes through a mule. One loop per instance, ~30fps.
      if (!latest.current.reduced) {
        let raf = 0;
        let last = 0;
        let offset = 0;
        const step = (now: number) => {
          if (now - last > 33) {
            last = now;
            offset = (offset - 1) % 12; // 12 = dash + gap, so the pattern repeats seamlessly
            cy.edges('.flow').style('line-dash-offset', offset);
          }
          raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        cy.one('destroy', () => cancelAnimationFrame(raf));
      }
    },
    [qaKey, interactive],
  );

  // The tooltip sits in a corner so it never covers the account or payments being inspected:
  // top-left, or bottom-left when the hovered element is itself in the top-left quarter.
  const tipAtBottom = !!hover && hover.x < hover.w / 2 && hover.y < hover.h / 2;

  return (
    <Box sx={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <CytoscapeComponent elements={prepared.elements} stylesheet={stylesheet} layout={layout} cy={attach} style={{ width: '100%', height: '100%' }} />

        {hover && (
          <Box
            sx={{ position: 'absolute', left: 12, ...(tipAtBottom ? { bottom: 12 } : { top: 12 }), zIndex: 3, pointerEvents: 'none', bgcolor: tokens.ink, color: tokens.white, borderRadius: 1, px: 1.5, py: 1.25, maxWidth: 240, boxShadow: `0 4px 16px ${alpha(tokens.ink, 0.25)}` }}
          >
            {hover.kind === 'node' ? (
              <>
                <Typography sx={{ ...monoText, fontSize: '0.8125rem', fontWeight: 600, wordBreak: 'break-all' }}>{hover.label}</Typography>
                <Typography sx={{ fontSize: '0.75rem', color: hover.tier === 'mule' ? tokens.sealOnInk : tokens.paperOnInk, mb: 0.75 }}>
                  {TIER_NAME[hover.tier]}{hover.focus ? ', the account in focus' : ''}
                </Typography>
                {hover.payers > 0 && <Typography sx={{ fontSize: '0.8125rem' }}>Received {formatINR(hover.moneyIn)} from {plural(hover.payers, 'account')}</Typography>}
                {hover.payees > 0 && <Typography sx={{ fontSize: '0.8125rem' }}>Sent {formatINR(hover.moneyOut)} to {plural(hover.payees, 'account')}</Typography>}
              </>
            ) : (
              <>
                <Typography sx={{ ...monoText, fontSize: '0.75rem', wordBreak: 'break-all' }}>{hover.from}</Typography>
                <Typography sx={{ fontSize: '0.75rem', color: tokens.paperOnInk }}>paid</Typography>
                <Typography sx={{ ...monoText, fontSize: '0.75rem', wordBreak: 'break-all', mb: 0.5 }}>{hover.to}</Typography>
                {hover.amount > 0 && <Typography sx={{ ...monoText, fontSize: '0.875rem', fontWeight: 600 }}>{formatINR(hover.amount)}</Typography>}
                {hover.flow && <Typography sx={{ fontSize: '0.75rem', color: tokens.sealOnInk }}>Passes through a flagged mule</Typography>}
              </>
            )}
          </Box>
        )}
      </Box>

      {legend && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2.5, rowGap: 0.5, borderTop: `1px solid ${tokens.rule}`, bgcolor: tokens.sheet, px: 2, py: 1 }}>
          <Swatch label="Account in focus"><circle cx={13} cy={7} r={5} fill={tokens.sheet} stroke={tokens.thread} strokeWidth={2.5} /></Swatch>
          {prepared.has.mule && <Swatch label="Flagged mule"><circle cx={13} cy={7} r={5} fill={tokens.seal} /></Swatch>}
          {prepared.has.suspect && <Swatch label="Suspected cash-out"><circle cx={13} cy={7} r={5} fill={tokens.ochre} /></Swatch>}
          {prepared.has.amounts && (
            <Swatch label="Line width: amount">
              <path d="M2 10 L24 10" stroke={tokens.edge} strokeWidth={1.2} />
              <path d="M2 4 L24 4" stroke={tokens.edge} strokeWidth={4} />
            </Swatch>
          )}
          {prepared.has.flow && (
            <Swatch label="Money through a mule"><path d="M2 7 L24 7" stroke={tokens.seal} strokeWidth={2} strokeDasharray={reduced ? undefined : '5 3'} /></Swatch>
          )}
          {prepared.positioned && <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>Payers left, payees right</Typography>}
        </Box>
      )}
    </Box>
  );
};

export default PaymentGraph;
