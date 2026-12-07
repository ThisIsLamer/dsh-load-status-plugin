/**
 * Browser half of dsh-server-metrics.
 *
 * Registers one entry in the sidebar footer action slot — the slim row above
 * the More button — claiming the full row width, so it never shares a line
 * with, or shifts, any native control: the More button and the connection
 * indicator keep their own row untouched, reconnect or not.
 *
 * The row is three equal meter sections, one per metric: an icon, a thin
 * rounded progress bar, and the percentage as tabular text. The bar fill and
 * the icon are colored by load — green below 60%, orange below 85%, red
 * above — and a tooltip on hover carries the details (cores, GB used/total,
 * watched path). Total height stays under the More button's row.
 *
 * Numbers come from the Host route `api/server-metrics/state`, polled every
 * 5 seconds; a failed poll keeps the last readings instead of blinking.
 */
window.__ModuleLoader__.load({
  id: 'dsh-server-metrics',
  factory(require) {
    const React = require('react');
    const ui = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;

    const NS = 'server-metrics';
    const ROUTE = 'api/server-metrics/';
    const POLL_MS = 5000;

    /** Icon per meter, identifying the metric without a text label. */
    const METER_ICONS = Object.freeze({
      cpu: ui.IconGaugeOutlineRegular,
      memory: ui.IconDataOutlineRegular,
      disk: ui.IconDatabaseOutlineRegular,
    });

    const en = {
      'cpu.tip': 'CPU — processor load {percent}% ({cores} cores)',
      'memory.tip': 'RAM — memory {percent}% ({used} of {total})',
      'disk.tip': 'Disk — {percent}% used ({used} of {total}) at {path}',
      'disk.unavailable': 'Disk usage unavailable at {path}',
      'unit.gb': 'GB',
    };

    const ru = {
      'cpu.tip': 'ЦП — загрузка процессора {percent}% (ядер: {cores})',
      'memory.tip': 'ОЗУ — память {percent}% ({used} из {total})',
      'disk.tip': 'Диск — занято {percent}% ({used} из {total}), путь: {path}',
      'disk.unavailable': 'Диск недоступен: {path}',
      'unit.gb': 'ГБ',
    };

    const zh = {
      'cpu.tip': 'CPU — 处理器负载 {percent}%（{cores} 核）',
      'memory.tip': '内存 — 占用 {percent}%（{used} / {total}）',
      'disk.tip': '磁盘 — 已用 {percent}%（{used} / {total}），路径：{path}',
      'disk.unavailable': '磁盘信息不可用：{path}',
      'unit.gb': 'GB',
    };

    const CSS = `
/* The strip is in normal flow (flex:0 0 auto) and never positioned, so it can
   only take height from the list above it — it can never overlap it. */
.ssm-row{display:flex;align-items:center;width:100%;flex:0 0 auto;gap:0;
  padding:1px 2px;background:var(--dsw-specific-sidebar-fill)}
.ssm-meter{position:relative;flex:1;min-width:0;display:flex;align-items:center;gap:7px;height:22px;padding:0 7px;border-radius:8px;cursor:default}
.ssm-meter+.ssm-meter{border-left:.5px solid var(--dsw-alias-border-l4)}
.ssm-meter:hover{background:var(--dsw-alias-interactive-bg-hover)}
.ssm-meter:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.ssm-icon{flex:none;display:inline-flex}
.ssm-track{flex:1;min-width:0;height:4px;border-radius:2px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden}
.ssm-fill{display:block;height:100%;border-radius:inherit;transition:width .4s ease}
.ssm-value{flex:none;min-width:33px;text-align:right;font-size:11px;font-weight:500;line-height:14px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
/* Tap/hover bubble: anchored to its meter, never wider than the sidebar. */
.ssm-pop{position:absolute;bottom:calc(100% + 6px);z-index:40;min-width:140px;max-width:230px;
  background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,#22242a));color:var(--dsw-alias-label-primary);
  border:.5px solid var(--dsw-alias-border-l3);border-radius:10px;padding:8px 10px;text-align:left;
  font-size:12px;line-height:16px;font-weight:400;white-space:normal;
  box-shadow:0 8px 24px rgba(0,0,0,.24);pointer-events:none}
.ssm-pop0{left:0}
.ssm-pop1{left:50%;transform:translateX(-50%)}
.ssm-pop2{right:0}
/* Narrow phones and short viewports: the strip shrinks to a slim 16px line so
   the session list keeps almost all of its height. */
@media (max-width:520px),(max-height:760px){
  .ssm-row{padding:0 1px}
  .ssm-meter{gap:5px;height:16px;padding:0 4px;border-radius:6px}
  .ssm-icon svg{width:11px;height:11px}
  .ssm-track{height:3px}
  .ssm-value{min-width:26px;font-size:10px;line-height:12px}
}
/* Very short screens (landscape phones, small windows): drop the icons and keep
   only the bars and numbers, so the strip is a 14px hairline. */
@media (max-height:640px){
  .ssm-icon{display:none}
  .ssm-meter{gap:4px;height:14px;padding:0 3px}
  .ssm-track{height:2px}
  .ssm-value{min-width:24px;font-size:9.5px;line-height:11px}
}
`;

    // ---------------------------------------------------------------------
    // Pure presentation helpers (unit-tested without a DOM)
    // ---------------------------------------------------------------------

    /** Load color: green below 60, orange below 85, red above. */
    function toneOf(percent) {
      if (percent >= 85) return 'var(--ssm-red)';
      if (percent >= 60) return 'var(--ssm-orange)';
      return 'var(--ssm-green)';
    }

    /** Everything one meter draw needs, derived from a percentage. */
    function meterSpec(percent) {
      const safe = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
      return {
        percent: safe,
        width: `${safe}%`,
        color: toneOf(safe),
        text: `${Math.round(safe)}%`,
      };
    }

    /** `9.7 ГБ` / `118 ГБ`; values below 100 GB keep one decimal. */
    function gbText(bytes, unit) {
      const value = bytes / 2 ** 30;
      return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
    }

    /** Localized tip lines for the three meters. */
    function tipsOf(state, t) {
      const unit = t('unit.gb');
      return {
        cpu: t('cpu.tip', { percent: state.cpu.percent, cores: state.cpu.cores }),
        memory: t('memory.tip', {
          percent: state.memory.percent,
          used: gbText(state.memory.usedBytes, unit),
          total: gbText(state.memory.totalBytes, unit),
        }),
        disk: state.disk.unavailable === true
          ? t('disk.unavailable', { path: state.disk.path })
          : t('disk.tip', {
            percent: state.disk.percent,
            used: gbText(state.disk.usedBytes, unit),
            total: gbText(state.disk.totalBytes, unit),
            path: state.disk.path,
          }),
      };
    }

    // ---------------------------------------------------------------------
    // Application
    // ---------------------------------------------------------------------

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { en, ru, zh }), 'server-metrics: dictionaries');
      const t = ctx.locale.bind(NS);

      const style = document.createElement('style');
      style.textContent = `:root{--ssm-green:#4c9e4b;--ssm-orange:#d98a2b;--ssm-red:#e0533d}${CSS}`;
      document.head.append(style);
      ctx.effect(() => () => style.remove(), 'server-metrics: styles');

      const routeUrl = (endpoint) => new URL(ROUTE + endpoint, document.baseURI).href;
      const loadState = async () => {
        const response = await fetch(routeUrl('state'), { method: 'GET', credentials: 'same-origin' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      };

      /** Hover only exists for real pointers; touch and pen use tap instead. */
      const HOVER_QUERY = '(hover: hover) and (pointer: fine)';

      /** Whether the current device points with a hovering mouse. */
      function useHoverCapable() {
        const [canHover, setCanHover] = React.useState(() => {
          try {
            return typeof matchMedia === 'function' ? matchMedia(HOVER_QUERY).matches : true;
          } catch {
            return true;
          }
        });
        React.useEffect(() => {
          if (typeof matchMedia !== 'function') return undefined;
          const query = matchMedia(HOVER_QUERY);
          const update = () => setCanHover(query.matches);
          update();
          query.addEventListener?.('change', update);
          return () => query.removeEventListener?.('change', update);
        }, []);
        return canHover;
      }

      /**
       * One meter: icon, thin progress bar, percentage, and a details bubble.
       * A mouse opens the bubble on hover; touch and pen open it on tap, and a
       * second tap (or a tap outside the strip, or Escape) closes it.
       */
      function Meter({ percent, tip, icon, index, open, setOpen, canHover }) {
        const spec = meterSpec(percent);
        const Icon = icon;
        const isOpen = open === index;
        const toggle = () => setOpen(isOpen ? null : index);
        return h('span', {
          className: 'ssm-meter',
          role: 'img',
          'aria-label': tip,
          tabIndex: 0,
          onPointerEnter: canHover ? () => setOpen(index) : undefined,
          onPointerLeave: canHover ? () => setOpen(null) : undefined,
          onFocus: canHover ? () => setOpen(index) : undefined,
          onBlur: canHover ? () => setOpen(null) : undefined,
          onPointerDown: (event) => {
            // Touch and pen have no hover: the tap itself toggles the bubble.
            if (event.pointerType === 'mouse') return;
            event.preventDefault();
            toggle();
          },
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggle();
            } else if (event.key === 'Escape') {
              setOpen(null);
            }
          },
        },
        h('span', { className: 'ssm-icon', style: { color: spec.color }, 'aria-hidden': 'true' }, h(Icon, { size: 13 })),
        h('span', { className: 'ssm-track', 'aria-hidden': 'true' },
          h('span', { className: 'ssm-fill', style: { width: spec.width, background: spec.color } })),
        h('span', { className: 'ssm-value' }, spec.text),
        isOpen ? h('span', { className: `ssm-pop ssm-pop${index}`, role: 'tooltip' }, tip) : null);
      }

      /** The footer entry: polls the Host and renders the three meters. */
      function ServerMetrics({ wide }) {
        const [state, setState] = React.useState(null);
        const [open, setOpen] = React.useState(null);
        const row = React.useRef(null);
        const canHover = useHoverCapable();

        React.useEffect(() => {
          let alive = true;
          const poll = async () => {
            try {
              const fresh = await loadState();
              if (alive) setState(fresh);
            } catch {
              // A failed poll keeps the last readings; a broken Host shows
              // stale meters rather than a blinking footer.
            }
          };
          poll();
          const timer = setInterval(poll, POLL_MS);
          return () => { alive = false; clearInterval(timer); };
        }, []);

        // Any tap outside the strip dismisses the open bubble.
        React.useEffect(() => {
          if (open === null) return undefined;
          const dismiss = (event) => {
            if (row.current !== null && row.current.contains(event.target)) return;
            setOpen(null);
          };
          document.addEventListener('pointerdown', dismiss, true);
          return () => document.removeEventListener('pointerdown', dismiss, true);
        }, [open]);

        if (!wide || state === null) return null;
        const tips = tipsOf(state, t);
        const meters = [
          { percent: state.cpu.percent, tip: tips.cpu, icon: METER_ICONS.cpu },
          { percent: state.memory.percent, tip: tips.memory, icon: METER_ICONS.memory },
          { percent: state.disk.percent, tip: tips.disk, icon: METER_ICONS.disk },
        ];
        return h('span', { className: 'ssm-row', ref: row },
          meters.map((meter, index) => h(Meter, {
            key: index, index, open, setOpen, canHover,
            percent: meter.percent, tip: meter.tip, icon: meter.icon,
          })));
      }

      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'server-metrics',
        order: 5,
        locale: NS,
        inject: (props) => ({ wide: props?.wide !== false }),
      }, ServerMetrics), 'server-metrics: sidebar footer entry');
    }

    return { inject: ['slots', 'locale'], apply };
  }
});
