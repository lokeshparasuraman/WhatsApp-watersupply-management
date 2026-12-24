import { useId } from 'react';

export type VesselVariant = '20l' | '10l' | '5l' | '1l-case' | '500ml-case' | '300ml-case';

interface WaterVesselVisualProps {
  variant: VesselVariant;
  className?: string;
}

/**
 * Studio-lit, 100% label-free & unbranded optical polycarbonate / PET water containers.
 * Uses unique SVG gradient IDs per instance so multiple vessels on the same page render cleanly.
 */
export function WaterVesselVisual({ variant, className }: WaterVesselVisualProps) {
  const uid = useId().replace(/:/g, '');
  const bodyGrad = `wv-body-${uid}`;
  const waterGrad = `wv-water-${uid}`;
  const specGrad = `wv-spec-${uid}`;
  const capGrad = `wv-cap-${uid}`;
  const shadowGrad = `wv-shadow-${uid}`;

  return (
    <svg
      viewBox="0 0 240 280"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="Unbranded purified water container"
    >
      <defs>
        <linearGradient id={bodyGrad} x1="42" y1="30" x2="198" y2="250" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E6F6FE" stopOpacity="0.95" />
          <stop offset="28%" stopColor="#BFE8FB" stopOpacity="0.72" />
          <stop offset="64%" stopColor="#8FD4F4" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#D7F1FD" stopOpacity="0.92" />
        </linearGradient>

        <linearGradient id={waterGrad} x1="120" y1="68" x2="120" y2="246" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.42" />
          <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#0284C7" stopOpacity="0.38" />
        </linearGradient>

        <linearGradient id={specGrad} x1="65" y1="40" x2="108" y2="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
        </linearGradient>

        <linearGradient id={capGrad} x1="96" y1="18" x2="144" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="55%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>

        <radialGradient id={shadowGrad} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0F2942" stopOpacity="0.20" />
          <stop offset="65%" stopColor="#0F2942" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#0F2942" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Studio Contact Shadow */}
      <ellipse cx="120" cy="259" rx={variant.includes('case') ? 78 : 64} ry="11" fill={`url(#${shadowGrad})`} />

      {variant === '20l' && (
        <g>
          {/* Cap & Tamper Seal Neck */}
          <rect x="105" y="18" width="30" height="14" rx="4" fill={`url(#${capGrad})`} />
          <rect x="103" y="30" width="34" height="5" rx="2.5" fill="#0EA5E9" />
          <path
            d="M107 35 H133 L137 56 H103 L107 35 Z"
            fill={`url(#${bodyGrad})`}
            stroke="#7CC4E8"
            strokeWidth="1.3"
          />

          {/* Conical Shoulder + Ribbed 20L Dispenser Body (Zero Brand Labels) */}
          <path
            d="M103 56 C86 64 60 73 57 92 C55 104 56 222 57 233 C58 246 72 252 120 252 C168 252 182 246 183 233 C184 222 185 104 183 92 C180 73 154 64 137 56 Z"
            fill={`url(#${bodyGrad})`}
            stroke="#67B7DF"
            strokeWidth="1.5"
          />

          {/* Internal Crystal Water Column & Meniscus */}
          <path
            d="M59 95 C80 91 160 91 181 95 L181 232 C180 244 166 249 120 249 C74 249 60 244 59 232 Z"
            fill={`url(#${waterGrad})`}
          />
          <ellipse cx="120" cy="95" rx="60" ry="5.5" fill="#E0F4FE" fillOpacity="0.72" stroke="#7DD3FC" strokeWidth="1" />

          {/* Structural Polycarbonate Ribs (Clean Unbranded Industrial Geometry) */}
          <path d="M57 116 C92 121 148 121 183 116" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="2.2" />
          <path d="M57 118 C92 123 148 123 183 118" stroke="#3898C8" strokeOpacity="0.32" strokeWidth="1.2" />

          <path d="M56 156 C92 161 148 161 184 156" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="2.2" />
          <path d="M56 158 C92 163 148 163 184 158" stroke="#3898C8" strokeOpacity="0.32" strokeWidth="1.2" />

          <path d="M56 196 C92 201 148 201 184 196" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="2.2" />
          <path d="M56 198 C92 203 148 203 184 198" stroke="#3898C8" strokeOpacity="0.32" strokeWidth="1.2" />

          <path d="M58 228 C92 233 148 233 182 228" stroke="#3898C8" strokeOpacity="0.36" strokeWidth="1.4" />

          {/* Left Optical Glass Specular Highlight */}
          <path
            d="M71 84 C68 100 68 224 72 239 C76 241 83 242 86 239 C82 222 82 100 86 80 C80 81 74 82 71 84 Z"
            fill={`url(#${specGrad})`}
          />
          <path
            d="M166 88 C169 110 169 218 166 236"
            stroke="#FFFFFF"
            strokeOpacity="0.52"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </g>
      )}

      {variant === '10l' && (
        <g>
          {/* Integrated Top Carry Handle */}
          <path
            d="M93 43 C93 26 147 26 147 43"
            stroke="#5BB5E2"
            strokeWidth="6.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M93 43 C93 26 147 26 147 43"
            stroke="#E0F4FE"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />

          {/* Cap & Collar */}
          <rect x="106" y="38" width="28" height="13" rx="4" fill={`url(#${capGrad})`} />
          <rect x="103" y="50" width="34" height="5" rx="2.5" fill="#0EA5E9" />
          <path d="M106 55 H134 L138 70 H102 L106 55 Z" fill={`url(#${bodyGrad})`} stroke="#7CC4E8" strokeWidth="1.3" />

          {/* 10L Medium Jar Silhouette */}
          <path
            d="M102 70 C84 78 63 89 61 107 C59 124 60 222 62 234 C64 246 79 252 120 252 C161 252 176 246 178 234 C180 222 181 124 179 107 C177 89 156 78 138 70 Z"
            fill={`url(#${bodyGrad})`}
            stroke="#67B7DF"
            strokeWidth="1.5"
          />

          {/* Water Fill */}
          <path
            d="M63 110 C85 106 155 106 177 110 L176 233 C174 244 159 249 120 249 C81 249 66 244 64 233 Z"
            fill={`url(#${waterGrad})`}
          />
          <ellipse cx="120" cy="110" rx="56" ry="5" fill="#E0F4FE" fillOpacity="0.74" stroke="#7DD3FC" strokeWidth="1" />

          {/* Clean Structural Rings */}
          <path d="M61 136 C95 141 145 141 179 136" stroke="#FFFFFF" strokeOpacity="0.68" strokeWidth="2.1" />
          <path d="M61 138 C95 143 145 143 179 138" stroke="#3898C8" strokeOpacity="0.30" strokeWidth="1.2" />

          <path d="M61 182 C95 187 145 187 179 182" stroke="#FFFFFF" strokeOpacity="0.68" strokeWidth="2.1" />
          <path d="M61 184 C95 189 145 189 179 184" stroke="#3898C8" strokeOpacity="0.30" strokeWidth="1.2" />

          <path d="M62 224 C95 229 145 229 178 224" stroke="#3898C8" strokeOpacity="0.34" strokeWidth="1.3" />

          {/* Specular Refraction */}
          <path
            d="M75 98 C72 115 72 222 76 238 C80 240 86 241 89 238 C85 220 85 115 89 95 C83 96 78 97 75 98 Z"
            fill={`url(#${specGrad})`}
          />
          <path
            d="M163 102 C166 122 166 216 163 235"
            stroke="#FFFFFF"
            strokeOpacity="0.52"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>
      )}

      {variant === '5l' && (
        <g>
          {/* Ergonomic Wide Loop Carry Handle */}
          <path
            d="M95 72 V54 C95 45 103 40 120 40 C137 40 145 45 145 54 V72"
            stroke="#55B2E0"
            strokeWidth="6.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M95 72 V54 C95 45 103 40 120 40 C137 40 145 45 145 54 V72"
            stroke="#E6F6FE"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Wide Screw Cap */}
          <rect x="103" y="57" width="34" height="15" rx="4.5" fill={`url(#${capGrad})`} />
          <rect x="100" y="71" width="40" height="5" rx="2.5" fill="#0EA5E9" />

          {/* Contoured Rounded 5L Carry Bottle (Matches Reference Silhouette Without Any Sticker) */}
          <path
            d="M102 76 C77 88 58 116 58 158 C58 205 73 239 87 248 C96 253 144 253 153 248 C167 239 182 205 182 158 C182 116 163 88 138 76 Z"
            fill={`url(#${bodyGrad})`}
            stroke="#67B7DF"
            strokeWidth="1.5"
          />

          {/* Water Fill */}
          <path
            d="M64 124 C90 120 150 120 176 124 C181 142 180 202 152 245 C142 250 98 250 88 245 C60 202 59 142 64 124 Z"
            fill={`url(#${waterGrad})`}
          />
          <ellipse cx="120" cy="124" rx="55" ry="4.8" fill="#E0F4FE" fillOpacity="0.76" stroke="#7DD3FC" strokeWidth="1" />

          {/* Subtle Wave Contours */}
          <path d="M60 156 C95 162 145 162 180 156" stroke="#FFFFFF" strokeOpacity="0.66" strokeWidth="2" />
          <path d="M62 186 C96 192 144 192 178 186" stroke="#FFFFFF" strokeOpacity="0.66" strokeWidth="2" />
          <path d="M69 216 C98 222 142 222 171 216" stroke="#3898C8" strokeOpacity="0.30" strokeWidth="1.3" />

          {/* Curved Optical Highlight */}
          <path
            d="M80 105 C69 138 70 198 88 236 C92 238 97 238 99 234 C83 198 82 140 93 103 Z"
            fill={`url(#${specGrad})`}
          />
          <path
            d="M159 112 C169 145 168 196 154 231"
            stroke="#FFFFFF"
            strokeOpacity="0.52"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>
      )}

      {(variant === '1l-case' || variant === '500ml-case' || variant === '300ml-case') && (
        <g>
          {/* Multi-Bottle Unbranded Studio Trio Representing Case Pack */}
          {(variant === '1l-case'
            ? [
                { cx: 76, top: 64, w: 40, h: 182, scale: 0.94 },
                { cx: 164, top: 64, w: 40, h: 182, scale: 0.94 },
                { cx: 120, top: 52, w: 44, h: 198, scale: 1 },
              ]
            : variant === '500ml-case'
              ? [
                  { cx: 68, top: 88, w: 34, h: 156, scale: 0.94 },
                  { cx: 172, top: 88, w: 34, h: 156, scale: 0.94 },
                  { cx: 94, top: 78, w: 36, h: 168, scale: 0.97 },
                  { cx: 146, top: 78, w: 36, h: 168, scale: 0.97 },
                  { cx: 120, top: 70, w: 38, h: 178, scale: 1 },
                ]
              : [
                  { cx: 68, top: 112, w: 34, h: 132, scale: 0.94 },
                  { cx: 172, top: 112, w: 34, h: 132, scale: 0.94 },
                  { cx: 94, top: 104, w: 36, h: 142, scale: 0.97 },
                  { cx: 146, top: 104, w: 36, h: 142, scale: 0.97 },
                  { cx: 120, top: 96, w: 38, h: 152, scale: 1 },
                ]
          ).map((b, idx) => {
            const left = b.cx - b.w / 2;
            const right = b.cx + b.w / 2;
            const shoulderY = b.top + 26;
            const bottomY = b.top + b.h;
            return (
              <g key={idx}>
                {/* Cap */}
                <rect x={b.cx - 7} y={b.top} width="14" height="9" rx="2.5" fill={`url(#${capGrad})`} />
                {/* Bottle Body */}
                <path
                  d={`M${b.cx - 6} ${b.top + 9} H${b.cx + 6} L${right} ${shoulderY} V${bottomY - 10} C${right} ${bottomY - 3} ${right - 6} ${bottomY} ${b.cx} ${bottomY} C${left + 6} ${bottomY} ${left} ${bottomY - 3} ${left} ${bottomY - 10} V${shoulderY} Z`}
                  fill={`url(#${bodyGrad})`}
                  stroke="#67B7DF"
                  strokeWidth="1.25"
                />
                {/* Water Fill */}
                <rect
                  x={left + 1.5}
                  y={shoulderY + 4}
                  width={b.w - 3}
                  height={bottomY - shoulderY - 8}
                  rx="6"
                  fill={`url(#${waterGrad})`}
                />
                {/* Subtle Unbranded Grip Ribs */}
                <line
                  x1={left + 2}
                  y1={shoulderY + (bottomY - shoulderY) * 0.36}
                  x2={right - 2}
                  y2={shoulderY + (bottomY - shoulderY) * 0.36}
                  stroke="#FFFFFF"
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                />
                <line
                  x1={left + 2}
                  y1={shoulderY + (bottomY - shoulderY) * 0.64}
                  x2={right - 2}
                  y2={shoulderY + (bottomY - shoulderY) * 0.64}
                  stroke="#FFFFFF"
                  strokeOpacity="0.65"
                  strokeWidth="1.5"
                />
                {/* Specular Highlight */}
                <rect
                  x={left + 5}
                  y={shoulderY + 4}
                  width="5"
                  height={bottomY - shoulderY - 14}
                  rx="2.5"
                  fill={`url(#${specGrad})`}
                />
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
