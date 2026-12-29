// The products, drawn: flat shapes in the product's own tone (shop.css, the
// .shop-tone- rules), on a 200 by 200 field. They have to read at a thumbnail
// inside a page already drawn at 40%, so each is one silhouette and two or
// three large details, never an outline.

const MAIN = 'var(--art-main)'
const DEEP = 'var(--art-deep)'
const SOFT = 'var(--art-soft)'
const PAPER = 'var(--shop-paper)'
const WOOD = 'var(--shop-wood)'
const WOOD_DEEP = 'var(--shop-wood-deep)'
const METAL = 'var(--shop-metal)'
const LEAF = 'var(--shop-leaf)'
const LEAF_DEEP = 'var(--shop-leaf-deep)'
const GLOW = 'var(--shop-glow)'

const line = (stroke, strokeWidth) => ({ fill: 'none', stroke, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round' })

const DRAWINGS = {
  headphones: (
    <>
      <path d="M42 122V98a58 58 0 0 1 116 0v24" {...line(DEEP, 14)} />
      <path d="M58 72a50 50 0 0 1 84 0" {...line(SOFT, 10)} />
      <rect x="56" y="104" width="20" height="62" rx="10" fill={SOFT} />
      <rect x="124" y="104" width="20" height="62" rx="10" fill={SOFT} />
      <rect x="26" y="98" width="38" height="74" rx="18" fill={MAIN} />
      <rect x="136" y="98" width="38" height="74" rx="18" fill={MAIN} />
      <rect x="36" y="114" width="7" height="42" rx="3.5" fill={DEEP} />
      <rect x="157" y="114" width="7" height="42" rx="3.5" fill={DEEP} />
    </>
  ),
  onEar: (
    <>
      <path d="M46 126V102a54 54 0 0 1 108 0v24" {...line(DEEP, 8)} />
      <path d="M66 62a54 54 0 0 1 68 0" {...line(MAIN, 14)} />
      <circle cx="52" cy="136" r="31" fill={MAIN} />
      <circle cx="148" cy="136" r="31" fill={MAIN} />
      <circle cx="52" cy="136" r="17" fill={SOFT} />
      <circle cx="148" cy="136" r="17" fill={SOFT} />
      <circle cx="52" cy="136" r="6" fill={DEEP} />
      <circle cx="148" cy="136" r="6" fill={DEEP} />
    </>
  ),
  studio: (
    <>
      <path d="M52 160c2 26 40 26 40 6s34-20 34 2 30 18 44 6" {...line(DEEP, 5)} />
      <path d="M44 112V90a56 56 0 0 1 112 0v22" {...line(MAIN, 16)} />
      <path d="M44 100v18M156 100v18" {...line(METAL, 8)} />
      <ellipse cx="50" cy="130" rx="27" ry="36" fill={DEEP} />
      <ellipse cx="150" cy="130" rx="27" ry="36" fill={DEEP} />
      <ellipse cx="46" cy="130" rx="17" ry="25" fill={SOFT} />
      <ellipse cx="154" cy="130" rx="17" ry="25" fill={SOFT} />
    </>
  ),
  earbuds: (
    <>
      <rect x="40" y="98" width="120" height="70" rx="32" fill={MAIN} />
      <path d="M40 122h120" {...line(DEEP, 4)} />
      <rect x="92" y="134" width="16" height="6" rx="3" fill={SOFT} />
      <path d="M72 66v38" {...line(SOFT, 15)} />
      <path d="M128 66v38" {...line(SOFT, 15)} />
      <circle cx="66" cy="54" r="21" fill={MAIN} />
      <circle cx="134" cy="54" r="21" fill={MAIN} />
      <circle cx="60" cy="50" r="9" fill={DEEP} />
      <circle cx="140" cy="50" r="9" fill={DEEP} />
    </>
  ),
  speaker: (
    <>
      <path d="M70 46c0-26 60-26 60 0" {...line(DEEP, 9)} />
      <rect x="46" y="44" width="108" height="130" rx="30" fill={MAIN} />
      <circle cx="100" cy="124" r="35" fill={DEEP} />
      <circle cx="100" cy="124" r="21" fill={SOFT} />
      <circle cx="100" cy="124" r="8" fill={DEEP} />
      <circle cx="100" cy="68" r="13" fill={DEEP} />
      <circle cx="100" cy="68" r="5" fill={SOFT} />
    </>
  ),
  stand: (
    <>
      <path d="M58 116V86a42 42 0 0 1 84 0v30" {...line(METAL, 9)} />
      <rect x="44" y="96" width="26" height="50" rx="12" fill="var(--shop-ink-soft)" />
      <rect x="130" y="96" width="26" height="50" rx="12" fill="var(--shop-ink-soft)" />
      <rect x="92" y="52" width="16" height="116" rx="4" fill={WOOD} />
      <path d="M72 62a30 30 0 0 1 56 0l-4 12H76z" fill={WOOD_DEEP} />
      <rect x="56" y="162" width="88" height="14" rx="7" fill={WOOD_DEEP} />
    </>
  ),
  runner: (
    <>
      <path d="M16 142c0-10 4-12 10-12h148c10 0 16 6 16 16s-8 14-20 14H40c-16 0-24-6-24-18z" fill={PAPER} />
      <path d="M24 132c-4-20 0-44 8-58 10 6 24 6 32-4l12-12c12 18 32 36 62 44 30 7 46 14 48 30z" fill={MAIN} />
      <path d="M24 132c-4-20 0-44 8-58 6 4 12 5 18 4 0 22 4 40 14 54z" fill={DEEP} />
      <path d="M92 132c8-14 20-24 36-30" {...line(SOFT, 9)} />
      <path d="M112 134c6-10 16-20 30-26" {...line(SOFT, 9)} />
      <path d="M78 88l16-12M90 100l15-12M104 110l13-12" {...line(PAPER, 6)} />
      <path d="M22 150h160" {...line(DEEP, 5)} />
    </>
  ),
  trainer: (
    <>
      <path d="M18 134h166c6 0 8 4 8 10 0 12-6 16-16 16H34c-12 0-16-8-16-26z" fill={PAPER} />
      <path d="M22 136c-4-22-2-46 6-66h36c10 20 36 34 70 40 30 5 46 10 50 26z" fill={MAIN} />
      <path d="M150 114c18 4 30 10 34 22h-44c0-8 4-16 10-22z" fill={SOFT} />
      <path d="M28 70h36l5 10H26z" fill={DEEP} />
      <path d="M72 94l18-10M84 104l17-11M98 112l15-11" {...line(PAPER, 6)} />
      <path d="M20 146h170" {...line(DEEP, 4)} />
    </>
  ),
  boot: (
    <>
      <path d="M46 34h52c4 26 6 40 14 48 14 12 58 14 64 44v14H44c-4-40-2-76 2-106z" fill={MAIN} />
      <path d="M40 138h138c4 0 6 4 6 10v14H112l-6-8-6 8H44c-6 0-8-10-4-24z" fill={DEEP} />
      <path d="M42 30h58v16H42z" fill={SOFT} />
      <path d="M84 62h22M86 78h24M96 94h24" {...line(PAPER, 6)} />
      <path d="M50 138c-2-16-2-30 0-44h26c2 20 0 34-4 44z" fill={DEEP} opacity=".55" />
    </>
  ),
  slipOn: (
    <>
      <path d="M18 134h166c6 0 8 3 8 8 0 11-6 16-16 16H34c-12 0-16-6-16-24z" fill={WOOD} />
      <path d="M22 136c-4-16-2-34 6-48 12 6 30 8 48 4 20 12 44 14 68 18 26 5 38 12 40 26z" fill={MAIN} />
      <path d="M76 92c4 14 14 26 26 32l20-20c-16-2-32-4-46-12z" fill={SOFT} />
      <path d="M26 148h158" {...line(WOOD_DEEP, 5)} />
    </>
  ),
  jumper: (
    <>
      <path d="M70 34c18 12 42 12 60 0l34 16c10 18 18 62 20 98l-24 6-14-62v80H54V92l-14 62-24-6c2-36 10-80 20-98z" fill={MAIN} />
      <path d="M70 34c18 12 42 12 60 0l6 4c-14 22-58 22-72 0z" fill={SOFT} />
      <path d="M54 160h92v14H54zM16 146l25 6-3 12-24-6zM184 146l-25 6 3 12 24-6z" fill={DEEP} />
    </>
  ),
  jacket: (
    <>
      <path d="M68 40c20-18 44-18 64 0l32 14c12 20 18 58 20 94l-26 6-12-52v74H54v-74l-12 52-26-6c2-36 8-74 20-94z" fill={MAIN} />
      <path d="M66 42c20-24 48-24 68 0-6 20-20 30-34 30S72 62 66 42z" fill={DEEP} />
      <path d="M78 46c12-12 32-12 44 0-4 12-12 18-22 18s-18-6-22-18z" fill={SOFT} />
      <path d="M100 72v104" {...line(PAPER, 5)} />
      <path d="M66 126h22M112 126h22" {...line(DEEP, 7)} />
    </>
  ),
  tee: (
    <>
      <path d="M72 36c16 14 40 14 56 0l46 24-18 40-20-8v82H64V92l-20 8-18-40z" fill={MAIN} />
      <path d="M72 36c16 14 40 14 56 0l8 4c-16 22-56 22-72 0z" fill={DEEP} />
      <path d="M116 100h12v14h-12z" fill={SOFT} />
    </>
  ),
  backpack: (
    <>
      <path d="M78 42c0-24 44-24 44 0" {...line(DEEP, 9)} />
      <path d="M44 96c-14 6-16 24-14 56l16 6zM156 96c14 6 16 24 14 56l-16 6z" fill={DEEP} />
      <path d="M46 84c0-32 24-46 54-46s54 14 54 46v76c0 10-6 16-16 16H62c-10 0-16-6-16-16z" fill={MAIN} />
      <path d="M58 118h84v40c0 6-4 10-10 10H68c-6 0-10-4-10-10z" fill={DEEP} />
      <path d="M58 118h84v12H58z" fill={SOFT} />
      <path d="M64 86h72" {...line(SOFT, 6)} />
      <rect x="92" y="126" width="16" height="22" rx="5" fill={WOOD} />
    </>
  ),
  watch: (
    <>
      <path d="M74 60l6-40h40l6 40zM74 140l6 40h40l6-40z" fill={MAIN} />
      <path d="M90 26h20M90 174h20" {...line(DEEP, 5)} />
      <rect x="50" y="50" width="100" height="100" rx="32" fill={METAL} />
      <rect x="59" y="59" width="82" height="82" rx="25" fill="var(--shop-ink)" />
      <rect x="148" y="86" width="10" height="28" rx="5" fill={DEEP} />
      <path d="M100 76a24 24 0 1 1-22 15" {...line(SOFT, 8)} />
      <path d="M100 100V86M100 100l10 7" {...line(PAPER, 6)} />
    </>
  ),
  pan: (
    <>
      <path d="M134 66l44-44" {...line(DEEP, 18)} />
      <circle cx="176" cy="24" r="4" fill={SOFT} />
      <circle cx="88" cy="112" r="68" fill={MAIN} />
      <circle cx="88" cy="112" r="55" fill={DEEP} />
      <path d="M50 104a40 40 0 0 1 32-30" {...line(SOFT, 7)} />
    </>
  ),
  lamp: (
    <>
      <path d="M104 84l50-34 44 92-76 32z" fill={GLOW} />
      <rect x="28" y="162" width="88" height="14" rx="7" fill={DEEP} />
      <path d="M72 164L44 98l66-52" {...line(METAL, 9)} />
      <circle cx="44" cy="98" r="10" fill={DEEP} />
      <g transform="translate(128 66) rotate(-34)">
        <rect x="-10" y="-46" width="20" height="18" rx="6" fill={DEEP} />
        <path d="M-38 6a38 38 0 0 1 76 0z" fill={MAIN} />
        <rect x="-42" y="2" width="84" height="10" rx="5" fill={DEEP} />
      </g>
    </>
  ),
  mugs: (
    <>
      <path d="M120 74h52v54c0 14-8 22-22 22h-8c-14 0-22-8-22-22z" fill={SOFT} />
      <path d="M170 88c20-2 20 34 0 32" {...line(SOFT, 9)} />
      <path d="M36 84c-24-2-24 48 2 44" {...line(MAIN, 11)} />
      <path d="M34 66h82v76c0 18-10 28-28 28H62c-18 0-28-10-28-28z" fill={MAIN} />
      <path d="M34 66h82v28c-14 10-26-4-42 4s-28 4-40-2z" fill={DEEP} />
    </>
  ),
  kettle: (
    <>
      <path d="M62 118C40 116 44 78 18 66" {...line(MAIN, 12)} />
      <path d="M136 82c50-14 54 60 14 66" {...line(WOOD, 12)} />
      <path d="M70 72h64l16 82c2 12-4 18-14 18H68c-10 0-16-6-14-18z" fill={MAIN} />
      <path d="M66 72h72v12H66z" fill={DEEP} />
      <path d="M78 72c0-16 48-16 48 0z" fill={SOFT} />
      <circle cx="102" cy="52" r="8" fill={WOOD} />
    </>
  ),
  plant: (
    <>
      <path d="M100 118C98 80 74 52 40 50c0 34 24 64 60 68z" fill={LEAF} />
      <path d="M100 118c2-38 26-66 60-68 0 34-24 64-60 68z" fill={LEAF_DEEP} />
      <path d="M100 118c-16-34-14-68 0-96 14 28 16 62 0 96z" fill={LEAF} />
      <path d="M100 118c-22-14-44-12-66 4 22 14 46 12 66-4zM100 118c22-14 44-12 66 4-22 14-46 12-66-4z" fill={LEAF_DEEP} />
      <path d="M58 116h84l-10 54c-2 8-6 10-12 10H80c-6 0-10-2-12-10z" fill={MAIN} />
      <path d="M52 112h96v16H52z" fill={DEEP} />
    </>
  ),
  coffee: (
    <>
      <path d="M54 44h92l8 126c0 6-4 8-8 8H54c-4 0-8-2-8-8z" fill={MAIN} />
      <path d="M54 24h92v24H54z" fill={DEEP} />
      <rect x="64" y="78" width="72" height="68" rx="6" fill={PAPER} />
      <ellipse cx="90" cy="110" rx="12" ry="17" fill={DEEP} transform="rotate(-24 90 110)" />
      <ellipse cx="114" cy="114" rx="12" ry="17" fill={MAIN} transform="rotate(18 114 114)" />
      <path d="M86 98c6 8 2 16 8 24M110 101c-4 8 2 16 0 25" {...line(PAPER, 3)} />
    </>
  ),
  oil: (
    <>
      <rect x="86" y="16" width="28" height="24" rx="4" fill={WOOD} />
      <path d="M88 38h24v28c0 14 24 18 24 40v64c0 6-4 10-10 10H74c-6 0-10-4-10-10v-64c0-22 24-26 24-40z" fill={MAIN} />
      <rect x="64" y="110" width="72" height="50" fill={PAPER} />
      <path d="M84 136c8-16 24-18 34-10-6 14-20 20-34 10z" fill={LEAF} />
      <path d="M76 142c10-2 18-6 26-12" {...line(LEAF_DEEP, 4)} />
    </>
  ),
  honey: (
    <>
      <rect x="54" y="32" width="92" height="28" rx="7" fill={WOOD} />
      <path d="M50 66h100c8 0 12 6 12 14v78c0 12-8 20-20 20H58c-12 0-20-8-20-20V80c0-8 4-14 12-14z" fill={MAIN} />
      <path d="M38 80c0-8 4-14 12-14h100c8 0 12 6 12 14v8H38z" fill={SOFT} />
      <path d="M100 98l26 15v30l-26 15-26-15v-30z" fill={PAPER} />
      <path d="M100 112l14 8v16l-14 8-14-8v-16z" fill={DEEP} />
    </>
  ),
  tea: (
    <>
      <rect x="50" y="42" width="100" height="136" rx="10" fill={MAIN} />
      <path d="M46 34c0-6 4-10 10-10h88c6 0 10 4 10 10v22H46z" fill={DEEP} />
      <circle cx="100" cy="116" r="36" fill={SOFT} />
      <path d="M100 142c-20-14-20-36 0-54 20 18 20 40 0 54z" fill={LEAF_DEEP} />
      <path d="M100 104v36" {...line(PAPER, 4)} />
    </>
  ),
}

/** One product's drawing. The tone comes from a `shop-tone-…` class on something around it. */
export default function ProductArt({ art, className = 'shop-art' }) {
  return <svg className={className} viewBox="0 0 200 200" focusable="false">{DRAWINGS[art] ?? DRAWINGS.headphones}</svg>
}
