<template>
  <svg
    aria-hidden="true"
    viewBox="0 0 600 370"
    class="campus-scene"
    fill="none"
  >
    <defs>
      <linearGradient id="lake" x2="0" y2="1">
        <stop stop-color="#8dcfc1" />
        <stop offset="1" stop-color="#d4ebe0" />
      </linearGradient>
      <g id="pine">
        <path fill="currentColor" d="M0 0C-37 54-28 94 0 95C30 92 30 48 0 0Z" />
        <path
          d="M0 108V37M0 76L-13 62M0 60L10 47"
          stroke="#154e47"
          stroke-width="3"
          stroke-linecap="round"
        />
      </g>
      <g id="windows" fill="#468979">
        <path v-for="i in 6" :key="i" :d="'M' + i * 13 + ' 0h6v16h-6z'" />
      </g>
    </defs>
    <circle class="scene-sun" cx="405" cy="110" r="67" fill="#ffcb79" />
    <path
      d="M109 168C210 142 195 86 274 127S377 117 472 133S548 79 600 79V255H92Z"
      fill="#c4e4d6"
    />
    <path
      d="M0 242Q84 158 143 175Q256 215 358 174T600 119V263H0Z"
      fill="#94cbb6"
    />
    <g class="scene-clouds">
      <path
        d="M209 99h71m-54-10h26m180-4h82m-12-10h-34"
        stroke="white"
        stroke-linecap="round"
        stroke-width="6"
      />
    </g>
    <path
      d="M100 139Q63 107 100 89T151 89Q165 117 133 107T147 61Q175 41 208 39"
      stroke="#4b9883"
      stroke-width="2"
      stroke-dasharray="5 7"
      stroke-linecap="round"
    />
    <path
      d="M187 29l81-14-47 50-5-20z"
      fill="#fff"
      stroke="#287c6a"
      stroke-width="2"
      stroke-linejoin="round"
    />
    <path d="M216 45l52-30-41 36-6 14z" fill="#398c75" />
    <g class="scene-birds">
      <path
        d="M312 95q9 0 14 8q5-11 16-11m172 30q10-2 14 5q4-11 14-11"
        stroke="#287060"
        stroke-width="3"
        stroke-linecap="round"
      />
    </g>
    <path d="M172 168h268v84H172z" fill="#fff7df" />
    <path d="M157 169l20-21h261l17 21z" fill="#247661" />
    <g v-for="x in [176, 345]" :key="x">
      <use href="#windows" :x="x" y="181" />
      <use href="#windows" :x="x" y="209" />
    </g>
    <path d="M270 244V122l36-25 36 25v122z" fill="#f4cf91" />
    <path d="M277 240V122l29-22 29 22v118z" fill="#fffbea" />
    <path d="M259 126l47-39 47 39h-17l-30-25-30 25z" fill="#1d6458" />
    <path d="M306 93V66" stroke="#206654" stroke-width="3" />
    <path d="M306 66l25 7-25 6" fill="#df8154" />
    <circle
      cx="306"
      cy="143"
      r="16"
      fill="#fff"
      stroke="#45816d"
      stroke-width="4"
    />
    <path
      d="M306 133v11l8 5"
      stroke="#285d53"
      stroke-linecap="round"
      stroke-width="3"
    />
    <path d="M290 246v-41a16 16 0 0 1 32 0v41" fill="#3c8973" />
    <path
      fill="#519e89"
      d="M0 260Q40 211 104 233Q126 185 185 222Q256 242 320 233Q510 188 600 224V298H0Z"
    />
    <use href="#pine" x="160" y="143" color="#388b71" />
    <use href="#pine" x="465" y="130" color="#328763" />
    <use href="#pine" x="121" y="169" color="#77b67a" />
    <use href="#pine" x="498" y="165" color="#77b67a" />
    <path fill="url(#lake)" d="M0 264Q185 247 300 256L600 237V370H0Z" />
    <path
      class="scene-water"
      d="M275 295h69m25-19h57m-137 46h100m-17 15h100m-178-31h24m84 0h25"
      stroke="#f6fff1"
      stroke-width="4"
      stroke-linecap="round"
    />
    <path
      d="M62 272Q209 210 348 259L349 277Q316 265 286 266Q246 227 202 276L181 277Q145 241 103 283L62 289Z"
      fill="#fff4d9"
    />
    <path d="M65 269Q210 208 349 257" stroke="#337d69" stroke-width="5" />
    <path
      d="M600 207Q532 178 504 237Q422 222 444 267Q568 282 363 370H600Z"
      fill="#20745d"
    />
    <use
      href="#pine"
      transform="translate(556 102) scale(1.5)"
      color="#106352"
    />
    <path
      d="M0 288Q57 228 133 260Q178 215 212 284Q274 266 280 330Q365 309 406 370H0Z"
      fill="#2a8067"
    />
    <path
      d="M0 331Q112 253 266 370H0ZM600 276Q510 277 458 370H600Z"
      fill="#105746"
    />
    <g stroke="#94c88b" stroke-linecap="round" stroke-width="4">
      <path
        d="M65 346l-5-51m6 37-23-18m20 7 13-20m447 57 27-53m-20 39 31-11m-22-9-3-20"
      />
    </g>
    <g fill="#fad087">
      <circle cx="150" cy="312" r="5" />
      <circle cx="166" cy="298" r="4" />
      <circle cx="489" cy="262" r="5" />
      <circle cx="480" cy="250" r="3" />
    </g>
  </svg>
</template>
