/**
 * The picture on the homepage: a scooter rides through the city while the food
 * rises out of its box like a genie. All movement is CSS, in landing.css.
 */

/** One stretch of city, 1440 wide. It is drawn twice, side by side, so it can scroll forever. */
function FarCity() {
  // x, width, height and roof of each building.
  const buildings = [
    [0, 90, 150, "flat"],
    [100, 120, 110, "dome"],
    [235, 70, 200, "flat"],
    [315, 110, 130, "flat"],
    [440, 150, 120, "dome"],
    [605, 80, 180, "flat"],
    [695, 100, 140, "flat"],
    [810, 60, 230, "flat"],
    [880, 130, 125, "dome"],
    [1025, 90, 170, "flat"],
    [1130, 120, 120, "flat"],
    [1265, 70, 210, "flat"],
    [1345, 85, 140, "flat"],
  ] as const;
  return (
    <g fill="#f58a1f">
      {buildings.map(([x, width, height, roof]) => (
        <g key={x}>
          <rect x={x} y={520 - height} width={width} height={height} />
          {roof === "dome" ? (
            <path
              d={`M${x + width * 0.2} ${520 - height}c${-width * 0.15} ${-width * 0.4} ${width * 0.2} ${-width * 0.5} ${width * 0.3} ${-width * 0.75}c${width * 0.1} ${width * 0.25} ${width * 0.45} ${width * 0.35} ${width * 0.3} ${width * 0.75}z`}
            />
          ) : (
            <path d={`M${x + 12} ${520 - height}v-22h30v22z`} />
          )}
        </g>
      ))}
    </g>
  );
}

function Shop({ x, wall, awning }: { x: number; wall: string; awning: string }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect y="352" width="210" height="168" fill={wall} />
      <rect y="352" width="210" height="14" fill="#2b1118" opacity="0.18" />
      <rect x="18" y="376" width="42" height="34" rx="4" fill="#ffd98a" />
      <rect x="84" y="376" width="42" height="34" rx="4" fill="#ffd98a" />
      <rect x="150" y="376" width="42" height="34" rx="4" fill="#ffd98a" />
      <rect x="16" y="452" width="104" height="68" fill="#5a1a22" />
      <rect x="16" y="486" width="104" height="8" fill="#ffd98a" />
      <rect x="138" y="446" width="54" height="74" rx="4" fill="#5a1a22" />
      {[0, 1, 2, 3, 4, 5, 6].map((stripe) => (
        <path
          key={stripe}
          d={`M${stripe * 32 - 7} 424h32v22a16 14 0 0 1-32 0z`}
          fill={stripe % 2 ? "#fff3e2" : awning}
        />
      ))}
    </g>
  );
}

function Palm({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <path d="M-6 520C-2 450 0 400 14 340l8 3C12 400 10 460 8 520z" fill="#7c2a1c" />
      <g fill="#1f7043">
        <path d="M18 342C-10 300-50 306-66 336C-36 324-8 330 18 342z" />
        <path d="M18 342C0 290-30 268-62 276C-30 288-4 312 18 342z" />
        <path d="M18 342C14 290 34 262 66 262C44 284 30 310 18 342z" />
        <path d="M18 342C40 302 78 302 98 328C68 320 42 328 18 342z" />
      </g>
    </g>
  );
}

function NearCity() {
  return (
    <g>
      <Shop x={40} wall="#d9480f" awning="#1f7043" />
      <Palm x={300} />
      <Shop x={390} wall="#a92e10" awning="#ffb627" />
      <Shop x={600} wall="#e2600f" awning="#a3231c" />
      <Palm x={870} />
      <Shop x={960} wall="#c93408" awning="#1f7043" />
      <Palm x={1260} />
    </g>
  );
}

/** The same drawing twice in a row, moving left by exactly one drawing. */
function Scrolling({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <g className={className}>
      {children}
      <g transform="translate(1440 0)">{children}</g>
    </g>
  );
}

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 242)`}>
      <circle r="36" fill="#2b1118" />
      <circle r="21" fill="#f4e3d6" />
      <g className="wheel" stroke="#75606a" strokeWidth="4">
        <path d="M-19 0H19M0-19V19M-13-13L13 13M13-13L-13 13" />
      </g>
      <circle r="7" fill="#2b1118" />
    </g>
  );
}

function Scooter() {
  return (
    <g>
      <ellipse cx="185" cy="282" rx="190" ry="10" fill="#1d080f" opacity="0.5" />
      <Wheel x={78} />
      <Wheel x={306} />
      <g className="ride">
        {/* Far leg, then the body from back to front. */}
        <path d="M262 98L304 214" stroke="#8b939c" strokeWidth="11" strokeLinecap="round" />
        <path
          d="M28 210C20 162 60 146 112 146h70c14 0 16 16 18 34l4 22h44c10 0 12-10 14-24l8-84c14 4 20 14 20 28l-8 78c-2 20-14 28-32 28H132c0-34-24-52-54-52c-22 0-40 8-50 34z"
          fill="#fff3e2"
        />
        <path
          d="M28 210C20 162 60 146 112 146h30c-42 10-84 20-114 64zM132 238c0-12-3-20-8-28h142c14 0 22-4 28-14c-4 28-14 42-34 42z"
          fill="#f3cfae"
        />
        <path d="M264 214c8-26 74-28 84 10l-22 4c-14-16-40-16-62-14z" fill="#fff3e2" />
        <path d="M96 146c0-14 10-18 24-18h54c14 0 20 8 20 18z" fill="#2b1118" />
        <circle cx="286" cy="104" r="12" fill="#ffb627" />
        <path d="M246 84l34 6" stroke="#2b1118" strokeWidth="9" strokeLinecap="round" />

        {/* The rider. */}
        <path
          d="M150 128C176 118 210 122 226 138L218 200"
          fill="none"
          stroke="#27406b"
          strokeWidth="27"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M206 206h36c6 0 8 12 0 12h-38c-6 0-6-12 2-12z" fill="#2b1118" />
        <path d="M126 130C122 92 130 58 156 48C184 42 194 62 190 88L184 132z" fill="#1f7043" />
        <path d="M126 130C122 92 130 58 156 48C140 74 140 104 146 131z" fill="#155232" />
        <path
          d="M164 72C178 100 206 102 250 88"
          fill="none"
          stroke="#2b8a55"
          strokeWidth="19"
          strokeLinecap="round"
        />
        <circle cx="254" cy="87" r="9" fill="#a8653e" />
        <path d="M160 34h26v18c-8 8-20 8-26 0z" fill="#a8653e" />
        <path d="M176 4c22 0 30 14 28 34c-10 10-26 12-34 4z" fill="#a8653e" />
        <path
          d="M144 26C142-6 166-20 186-16c18 4 26 16 24 28l-34 4c-2 16-6 24-14 28c-10-2-17-8-18-18z"
          fill="#c93408"
        />
        <path
          d="M144 26C142-6 166-20 186-16C164-8 154 8 154 38C148 36 145 32 144 26z"
          fill="#a02704"
        />

        {/* The box. Its lid is open for the genie. */}
        <path d="M8 34h104v104a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="#c93408" />
        <path d="M8 34h26v112H16a8 8 0 0 1-8-8z" fill="#a02704" />
        <path d="M8 34L-30 -26l8-6L22 34z" fill="#a02704" />
        <rect x="4" y="30" width="112" height="10" rx="4" fill="#7c1d03" />
        <text
          x="73"
          y="98"
          textAnchor="middle"
          fontSize="23"
          className="font-display"
          fontWeight="700"
          fill="#fff3e2"
        >
          Twiggy
        </text>
      </g>
    </g>
  );
}

function Biryani() {
  return (
    <g>
      <path d="M-52-6C-40-46 40-46 52-6z" fill="#ffcf5c" />
      <path
        d="M-30-22l12-6M-6-32l12 4M18-24l12 6M-14-14l12-2M10-12l14 2"
        stroke="#d9480f"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path d="M-4-34c-10-8-6-18 4-20c8 4 10 14-4 20z" fill="#1f7043" />
      <path d="M-60-8H60C58 28 34 44 0 44S-58 28-60-8z" fill="#c93408" />
      <path d="M-60-8h30C-28 24-14 40 0 44C-34 44-58 28-60-8z" fill="#a02704" />
      <rect x="-66" y="-13" width="132" height="11" rx="5.5" fill="#e2600f" />
    </g>
  );
}

function Dosa() {
  return (
    <g>
      <ellipse cy="20" rx="86" ry="20" fill="#d8c3b5" />
      <ellipse cy="14" rx="86" ry="20" fill="#ffffff" />
      <path d="M-74 6C-66-22 50-34 72-16C80-4 72 12 58 14C10 24-60 26-74 6z" fill="#e9962e" />
      <path d="M-74 6C-66-22 50-34 72-16C30-18-40-10-74 6z" fill="#f7b955" />
      <path
        d="M-40 0l24-5M0-6l22-3M-20 10l30-3M36-4l16-2"
        stroke="#b9661a"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <ellipse cx="44" cy="20" rx="16" ry="7" fill="#1f7043" />
      <ellipse cx="6" cy="25" rx="14" ry="6" fill="#fff3e2" stroke="#d8c3b5" strokeWidth="2" />
    </g>
  );
}

function Samosa() {
  return (
    <g>
      <path d="M0-38C8-38 46 20 44 28C36 38-36 38-44 28C-46 20-8-38 0-38z" fill="#e9962e" />
      <path d="M0-38C-8-38-46 20-44 28C-40 33-26 35-10 36C-18 10-12-16 0-38z" fill="#c4711c" />
      <path d="M14 0l8 14M6 16l6 10" stroke="#c4711c" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

function Chilli() {
  return (
    <g>
      <path d="M-34-20C-10-34 34-12 40 26C20 4-14 10-32-2C-40-8-40-16-34-20z" fill="#c93408" />
      <path d="M-34-20C-10-34 34-12 40 26C24-4-4-14-34-20z" fill="#ef5a28" />
      <path
        d="M-32-12c-8-2-14-8-16-18"
        fill="none"
        stroke="#1f7043"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </g>
  );
}

const DISHES = [
  { x: 912, y: 226, size: 0.8, Dish: Samosa },
  { x: 1015, y: 150, size: 1.05, Dish: Biryani },
  { x: 1200, y: 92, size: 1.05, Dish: Dosa },
  { x: 1355, y: 196, size: 0.9, Dish: Chilli },
];

export function DeliveryScene() {
  return (
    <svg
      role="img"
      aria-label="A Twiggy rider on a scooter, with a biryani, a dosa and a samosa rising out of the delivery box like a genie"
      viewBox="0 0 1440 620"
      preserveAspectRatio="xMaxYMax slice"
      className="scene"
    >
      <circle cx="1130" cy="270" r="230" fill="#ffd067" />
      {/* A little lower than drawn, so the headline stays on plain sky. */}
      <g transform="translate(0 104) scale(1 0.8)">
        <Scrolling className="far">
          <FarCity />
        </Scrolling>
        <Scrolling className="near">
          <NearCity />
        </Scrolling>
      </g>

      <rect y="520" width="1440" height="100" fill="#3a1220" />
      <rect y="520" width="1440" height="12" fill="#f3cfae" />
      <path
        className="road"
        d="M0 582H1560"
        stroke="#ffb627"
        strokeWidth="7"
        strokeDasharray="70 50"
      />

      {/* The genie: wide soft strokes from the box, up and over the rider. */}
      <g fill="none" stroke="#fff3e2" strokeLinecap="round">
        <path d="M966 334C950 290 900 290 902 236" strokeWidth="46" />
        <path d="M902 240C904 170 990 205 1060 176" strokeWidth="84" />
        <path d="M1040 184C1110 156 1130 122 1205 122S1330 160 1356 208" strokeWidth="104" />
        <path
          className="flow"
          d="M964 326C950 290 900 290 902 236C904 170 990 205 1060 176S1130 122 1205 122S1330 160 1356 208"
          stroke="#ffdcae"
          strokeWidth="9"
          strokeDasharray="90 60"
        />
      </g>
      {DISHES.map(({ x, y, size, Dish }, index) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${size})`}>
          <g className="float" style={{ animationDelay: `${index * -1.1}s` }}>
            <Dish />
          </g>
        </g>
      ))}

      <g transform="translate(908 312)">
        <Scooter />
      </g>
    </svg>
  );
}
