/* ============================================================================
   MODEL LIBRARY
   Sources are named per model. Rules attributed to ABOP are transcribed from
   Prusinkiewicz & Lindenmayer (1990), The Algorithmic Beauty of Plants.
   Crop models are FSPM-style constructions built for teaching, not literature
   parameterisations — each says so in its note.
   ==========================================================================*/
const PRESETS = [
{
  group: 'Fundamentals', id: 'koch', name: 'Quadratic Koch island',
  note: 'ABOP §1.3, Fig. 1.6 (after Mandelbrot). The simplest thing an L-system does: one production applied to every symbol at once. The string length explodes: 4 → 32 → 256 → 2048 segments after three steps. Drag <b>Derivation steps</b> and watch it happen.',
  src: `// ABOP Fig. 1.6  —  quadratic Koch island, n = 0…3, δ = 90°
axiom: F-F-F-F
F -> F-F+F+FF-F-F+F`,
  cfg: { autoScale: 1.6, n: 3, delta: 90, lenScale: 0.16, widthScale: 0.11, baseWidth: 0.5,
         growth: false, tropismE: 0, organScale: 1, camY: 0.1, view2d: true, woodyW: 99, ground: 'turf' }
},
{
  group: 'Fundamentals', id: 'anabaena', name: 'Anabaena catenula (1968)',
  note: "ABOP §1.2, eq. (1.1) — Lindenmayer's original object of study, a filament of cyanobacteria. a-cells are long and ready to divide, b-cells short; the subscript l/r is polarity, which fixes where each daughter appears. Cells therefore divide asynchronously and the filament keeps a non-repeating pattern. This is where L-systems come from — no geometry at all, just cell lineage.",
  src: `// after Lindenmayer (1968) / ABOP §1.2, eq. (1.1) and Fig. 1.4
// A = a-right, B = a-left, C = b-right, D = b-left
axiom: +(90)A
A -> B C
B -> D A
C -> A
D -> B

---- interpretation ----
A -> ;(1)!(0.10)F(0.34)
B -> ;(1)!(0.10)F(0.34)
C -> ;(2)!(0.075)F(0.19)
D -> ;(2)!(0.075)F(0.19)`,
  cfg: { autoScale: 2.2, n: 8, delta: 90, lenScale: 1, widthScale: 1, baseWidth: 0.1,
         growth: true, stemDur: 0.8, tropismE: 0, organScale: 1, view2d: true, woodyW: 99, ground: 'turf' }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124a', name: '(a) F → F[+F]F[−F]F',
  note: 'ABOP Fig. 1.24a, n = 5, δ = 25.7°. Every internode carries two lateral branches and continues — a strictly monopodial, self-similar shoot.',
  src: `// ABOP Fig. 1.24 (a)
axiom: F
F -> F[+F]F[-F]F`,
  cfg: { autoScale: 2.0, n: 5, delta: 25.7, lenScale: 0.09, widthScale: 0.055, baseWidth: 0.5,
         growth: true, stemDur: 1.0, tropismE: 0 }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124b', name: '(b) F → F[+F]F[−F][F]',
  note: 'ABOP Fig. 1.24b, n = 5, δ = 20°. One extra bracketed apex makes the crown denser and the silhouette rounder.',
  src: `// ABOP Fig. 1.24 (b)
axiom: F
F -> F[+F]F[-F][F]`,
  cfg: { autoScale: 2.0, n: 5, delta: 20, lenScale: 0.09, widthScale: 0.055, baseWidth: 0.5,
         growth: true, stemDur: 1.0, tropismE: 0 }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124c', name: '(c) F → FF−[−F+F+F]+[+F−F−F]',
  note: 'ABOP Fig. 1.24c, n = 4, δ = 22.5°. Two opposite three-segment side shoots — a sympodial-looking herb.',
  src: `// ABOP Fig. 1.24 (c)
axiom: F
F -> FF-[-F+F+F]+[+F-F-F]`,
  cfg: { autoScale: 1.8, n: 4, delta: 22.5, lenScale: 0.075, widthScale: 0.05, baseWidth: 0.5,
         growth: true, stemDur: 1.0, tropismE: 0 }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124d', name: '(d) X → F[+X]F[−X]+X',
  note: 'ABOP Fig. 1.24d, n = 7, δ = 20°. X is an apex, F an internode; F → FF makes existing internodes elongate while apices keep branching. The interpretation block below hangs a leaf on every apex — a homomorphism, so it changes the picture but never the L-system.',
  src: `// ABOP Fig. 1.24 (d)
axiom: X
X -> F[+X]F[-X]+X
F -> FF

---- interpretation ----
X -> [&(12)~L(0.055)]`,
  cfg: { autoScale: 2.0, n: 7, delta: 20, lenScale: 0.021, widthScale: 0.03, baseWidth: 0.5,
         growth: true, stemDur: 1.2, leafDur: 1.6, organScale: 1, tropismE: 0 }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124e', name: '(e) X → F[+X][−X]FX',
  note: 'ABOP Fig. 1.24e, n = 7, δ = 25.7°. Strictly opposite branching (two apices per node) with a continuing leader.',
  src: `// ABOP Fig. 1.24 (e)
axiom: X
X -> F[+X][-X]FX
F -> FF

---- interpretation ----
X -> [&(15)~L(0.05)]`,
  cfg: { autoScale: 2.0, n: 7, delta: 25.7, lenScale: 0.021, widthScale: 0.03, baseWidth: 0.5,
         growth: true, stemDur: 1.2, leafDur: 1.6, tropismE: 0 }
},
{
  group: 'Bracketed plants (ABOP Fig. 1.24)', id: 'f124f', name: '(f) X → F−[[X]+X]+F[+FX]−X',
  note: 'ABOP Fig. 1.24f, n = 5, δ = 22.5° — the fern-like one. Nested brackets put a branch inside a branch.',
  src: `// ABOP Fig. 1.24 (f)
axiom: X
X -> F-[[X]+X]+F[+FX]-X
F -> FF

---- interpretation ----
X -> [&(10)~L(0.07)]`,
  cfg: { autoScale: 1.8, n: 5, delta: 22.5, lenScale: 0.05, widthScale: 0.04, baseWidth: 0.5,
         growth: true, stemDur: 1.2, leafDur: 1.6, tropismE: 0 }
},
{
  group: 'Three-dimensional models', id: 'bush', name: 'ABOP bush with polygon leaves',
  note: 'ABOP Fig. 1.25, δ = 22.5° (shown at n = 6; the book plate uses n = 7, which is four times heavier to animate). Uses the full 3D turtle: & pitches, / rolls, ! narrows the stem, and { … } bounds a polygon that becomes a leaf blade. The rolls between branches are what makes it fill space.',
  src: `// ABOP Fig. 1.25
axiom: A
A -> [&FL!A]/////'[&FL!A]///////'[&FL!A]
F -> S/////F
S -> FL
L -> ['''^^{-f+f+f-|-f+f+f}]`,
  cfg: { autoScale: 1.8, n: 6, delta: 22.5, lenScale: 0.055, widthScale: 0.05, baseWidth: 0.5,
         widthDecay: 0.72, growth: true, stemDur: 1.1, tropismE: 0, ground: 'turf' }
},
{
  group: 'Three-dimensional models', id: 'phyllo', name: 'Phyllotaxis explorer',
  note: 'A single apex laying down one leaf per node, rotating by the divergence angle each time. Set DIVERGENCE to 137.5° (the golden angle) and successive leaves overlap as little as possible — they never line up into ranks; move it a few degrees and rows appear. Change it while it grows.',
  src: `#define DIVERGENCE 137.5 [0,180] {Divergence angle (deg)}
#define INTERNODE 0.045 [0.01,0.15] {Internode length (m)}
#define INSERT 62 [20,90] {Leaf insertion angle (deg)}
axiom: A(0)
A(n) : n < 34 -> F(INTERNODE)[/(DIVERGENCE*n)&(INSERT)~L(0.105+0.0012*n)]A(n+1)`,
  cfg: { n: 34, delta: 20, lenScale: 1, widthScale: 0.02, baseWidth: 0.5,
         growth: true, stemDur: 1.4, leafDur: 2.2, tropismE: 0, organScale: 1,
         camPhi: 0.72, camTheta: 0.35 }
},
{
  group: 'Trees (ABOP ch. 2)', id: 'honda-mono', name: 'Honda monopodial tree',
  note: 'ABOP Fig. 2.6 with Table 2.1 (a), after Honda (1971). A single dominant leader (A) sheds lateral axes (B, C) that themselves fork. r1/r2 are contraction ratios, wr the width ratio: wr = 0.707 ≈ 1/√2 is the da Vinci / pipe-model value for a bifurcation.',
  src: `// ABOP Fig. 2.6 — Honda's monopodial tree model
#define R1 0.9   [0.5,1.0]  {Trunk contraction r1}
#define R2 0.6   [0.3,1.0]  {Branch contraction r2}
#define A0 45    [5,90]     {Branching angle a0 (deg)}
#define A2 45    [5,90]     {Lateral angle a2 (deg)}
#define DIV 137.5 [0,180]   {Divergence angle (deg)}
#define WR 0.707 [0.5,0.95] {Width ratio wr}
axiom: A(1,0.068)
A(l,w) -> !(w)F(l)[&(A0)B(l*R2,w*WR)]/(DIV)A(l*R1,w*WR)
B(l,w) -> !(w)F(l)[-(A2)$C(l*R2,w*WR)]C(l*R1,w*WR)
C(l,w) -> !(w)F(l)[+(A2)$B(l*R2,w*WR)]B(l*R1,w*WR)

---- interpretation ----
A(l,w) -> [&(20)~L(0.15)]
B(l,w) -> [&(25)~L(0.13)]
C(l,w) -> [&(25)~L(0.13)]`,
  cfg: { n: 10, delta: 45, lenScale: 0.42, widthScale: 1, baseWidth: 0.068,
         growth: true, stemDur: 1.6, leafDur: 2.0, tropismE: 0,
         woodyW: 0.005, organScale: 1, ground: 'turf' }
},
{
  group: 'Trees (ABOP ch. 2)', id: 'honda-sym', name: 'Sympodial tree (Aono & Kunii)',
  note: 'ABOP Fig. 2.7 with Table 2.2 (a), after Aono & Kunii (1984), who extended Honda’s model. No leader survives: every apex splits into two unequal daughters, so the trunk is a relay of successive segments. r1 = 0.9, r2 = 0.7, a1 = 5°, a2 = 65° gives the classic asymmetric crown.',
  src: `// ABOP Fig. 2.7, Table 2.2 (a) — sympodial tree after Aono & Kunii (1984)
#define R1 0.9  [0.5,1.0]  {Contraction r1}
#define R2 0.7  [0.3,1.0]  {Contraction r2}
#define A1 5    [0,60]     {Angle a1 (deg)}
#define A2 65   [10,90]    {Angle a2 (deg)}
#define WR 0.707 [0.5,0.95] {Width ratio wr}
axiom: A(1,0.068)
A(l,w) -> !(w)F(l)[&(A1)B(l*R1,w*WR)]/(180)[&(A2)B(l*R2,w*WR)]
B(l,w) -> !(w)F(l)[+(A1)$B(l*R1,w*WR)][-(A2)$B(l*R2,w*WR)]

---- interpretation ----
B(l,w) -> [&(30)~L(0.16)]`,
  cfg: { n: 10, delta: 45, lenScale: 0.42, widthScale: 1, baseWidth: 0.068,
         growth: true, stemDur: 1.6, leafDur: 2.0, tropismE: 0,
         woodyW: 0.005, organScale: 1, ground: 'turf' }
},
{
  group: 'Trees (ABOP ch. 2)', id: 'ternary', name: 'Ternary branching with tropism',
  note: 'ABOP Fig. 2.8 with Table 2.3 (b): three daughters per node, segments that keep elongating by lr and thickening by vr = √3 each step (da Vinci’s rule for three equal daughters, w₁² = 3w₂²), and a gravity tropism T = (0, −1, 0), e = 0.14, n = 8. The tropism is part of the published figure: after every segment the heading turns toward T by e·|H × T|. Set <b>Tropism strength</b> to 0 under Model → Architecture and the crown loses its droop.',
  src: `// ABOP Fig. 2.8, Table 2.3 (b) — ternary branching; tropism T = (0,-1,0), e = 0.14
// lengths and widths x 0.0028 of the book's units, so every proportion is the book's
#define D1 137.5 [0,180]   {Divergence 1 (deg)}
#define D2 137.5 [0,180]   {Divergence 2 (deg)}
#define AA 18.95 [5,60]    {Branching angle (deg)}
#define LR 1.109 [1.0,1.3] {Elongation rate}
#define VR 1.732 [1.0,2.5] {Width increase}
axiom: !(0.0028)F(0.56)/(45)A
A -> !(0.0028*VR)F(0.14)[&(AA)F(0.14)A]/(D1)[&(AA)F(0.14)A]/(D2)[&(AA)F(0.14)A]
F(l) -> F(l*LR)
!(w) -> !(w*VR)

---- interpretation ----
A -> [~L(0.08)]`,
  cfg: { n: 8, delta: 18.95, lenScale: 1, widthScale: 1, baseWidth: 0.0028,
         growth: true, stemDur: 1.5, leafDur: 1.8, tropismE: 0.14,
         tropism: [0, -1, 0], woodyW: 0.012, organScale: 1, ground: 'turf' }
},
{
  group: 'Stochastic & context-sensitive', id: 'stoch', name: 'Stochastic branching',
  note: 'ABOP §1.7, Fig. 1.27 (n = 5; the book gives no angle, 25.7° is used here). Three productions compete for the same predecessor with probabilities .33, .33 and .34, so every run gives a different individual from the same genotype. Change the seed to resample; the population statistics stay the same.',
  src: `// ABOP Fig. 1.27 — a stochastic 0L-system
#seed 7
axiom: F
F -> F[+F]F[-F]F : 0.33
F -> F[+F]F      : 0.33
F -> F[-F]F      : 0.34

---- interpretation ----
F -> F[&(20)~L(0.045)]`,
  cfg: { autoScale: 1.8, n: 5, delta: 25.7, lenScale: 0.075, widthScale: 0.05, baseWidth: 0.5,
         growth: true, stemDur: 1.1, leafDur: 1.5, tropismE: 0 }
},
{
  group: 'Stochastic & context-sensitive', id: 'signal', name: 'Hogeweg–Hesper 2L-system',
  note: 'ABOP §1.8, Fig. 1.31 (a), n = 30, δ = 22.5° — based on the bracketed 2L-systems over {0, 1} that Hogeweg &amp; Hesper (1974) explored exhaustively (3,584 patterns). A module’s fate depends on both neighbours along its axis — side branches are skipped — so the branching pattern emerges from purely local interactions; the colours show the 0/1 states moving through the structure. <code>#ignore</code> hides + − F from the context test — delete it and no rule ever matches, because the turtle symbols then sit between the neighbours. The same neighbour-to-neighbour exchange can carry hormonal or carbon signals through an FSPM.',
  src: `// ABOP Fig. 1.31 (a): Hogeweg & Hesper (1974), n = 30, delta = 22.5
// the interpretation block colours the 0/1 states so the pattern is visible
#ignore + - F
axiom: F1F1F1
0 < 0 > 0 -> 0
0 < 0 > 1 -> 1[+F1F1]
0 < 1 > 0 -> 1
0 < 1 > 1 -> 1
1 < 0 > 0 -> 0
1 < 0 > 1 -> 1F1
1 < 1 > 0 -> 0
1 < 1 > 1 -> 0
* < + > * -> -
* < - > * -> +

---- interpretation ----
1 -> ;(2)
0 -> ;(0)`,
  cfg: { autoScale: 2.2, n: 30, delta: 22.5, lenScale: 0.06, widthScale: 0.045, baseWidth: 0.5,
         growth: true, stemDur: 1.0, tropismE: 0, woodyW: 99, ground: 'turf' }
},
{
  group: 'Crop FSPMs', id: 'potato', name: 'Potato — shoot, leaves and tubers',
  note: 'A teaching FSPM of <i>Solanum tuberosum</i>: one monopodial shoot adding a metamer per plastochron, each with an imparipinnate compound leaf (a homomorphism builds the five leaflets), ending in a terminal cyme. Basal stolons grow out and downward from the stem base and swell into tubers about 10 cm down. <b>TUBERS</b> sets how many are initiated; potential tuber size scales as N<sup>−1/3</sup>, which holds the plant’s potential tuber volume — its sink capacity — constant, so raising tuber number trades mean tuber weight against count at roughly constant yield: the number-versus-size trade-off of potato agronomy. Tubers start to fill three plastochrons after they form and keep filling for 32; their volume is their sink strength in <b>Physiology</b>. A leaf expands over five plastochrons, 10.6 days at 16 °C (Kirk &amp; Marshall 1992). Structure and parameters are illustrative — not a calibrated cultivar model. Switch on <b>Soil cutaway</b> under Scene to see the tubers.',
  src: `#define PHYLLO 137.5 [0,180]   {Divergence angle (deg)}
#define IL 0.032     [0.01,0.10]  {Internode length (m)}
#define INSERT 58    [20,85]      {Leaf insertion (deg)}
#define NMET 24      [6,32]       {Metamers before flowering}
#define STOLON 0.045 [0.02,0.09]  {Stolon internode (m)}
#define TUBERS 8     [1,16]      {Tubers set per plant}
#define TUBSIZE 0.105 [0.05,0.18] {Potential tuber size at 8 tubers (m)}
axiom: !(0.016)B(0)S(1)

// stolon initiation : one stolon per step until TUBERS are set
B(i) : i < TUBERS -> [/(137.5*i+40)U(0)]B(i+1)
B(i) : i >= TUBERS ->

// main shoot : one metamer per plastochron
S(n) : n < NMET -> !(0.016-0.00035*n)F(IL*(0.55+0.45*smoothstep(0,10,n)))[/(PHYLLO*n)&(INSERT)L(min(1.25,0.55+0.05*n))]S(n+1)
S(n) : n >= NMET -> F(IL*0.5)[/(PHYLLO*n)&(70)L(0.7)]K(0)

// terminal cyme
K(t) : t < 3 -> !(0.004)F(0.018)[&(55)/(90)~K(0.030)][&(55)/(210)~K(0.030)][&(55)/(330)~K(0.030)]K(t+1)

// stolon : grows horizontally underground, then swells into a tuber
U(n) : n < 1 -> !(0.005)&(120)F(STOLON)U(1)
U(n) : n > 0 && n < 5 -> !(0.005)+(11)^(3)F(STOLON*(1+0.18*n))U(n+1)
U(n) : n >= 5 -> ~T(TUBSIZE*pow(8/TUBERS,0.3333))

---- interpretation ----
L(s) -> !(0.0035)F(0.052*s)[+(64)~P(0.115*s)][-(64)~P(0.115*s)]F(0.050*s)[+(58)~P(0.132*s)][-(58)~P(0.132*s)]F(0.048*s)~P(0.152*s)`,
  cfg: { n: 26, delta: 30, lenScale: 1, widthScale: 1, baseWidth: 0.016,
         growth: true, stemDur: 1.6, leafDur: 5, organLag: 3, fruitDur: 32, organScale: 1,
         leafSen: 26, leafDrop: 8, tropismE: 0.002, leafDroop: 0.5, woodyW: 99, groundCut: false,
         fspm: true, ground: 'soil', dm: 0.21, tbase: 2, tmean: 16, plasto: 30,
         rad: 16, density: 4.0, k: 0.75, rue: 3.0,
         lma: 40, rhoStem: 70, rhoOrgan: 1080, rootShoot: 0.25 }
},
{
  group: 'Crop FSPMs', id: 'maize', name: 'Maize — monopodial cereal culm',
  note: 'A maize-like grass: distichous phyllotaxis (180°), one blade per node, blade length following a bell-shaped profile over rank, a lateral ear at node EARN and a terminal tassel. Grain maize is effectively non-tillering, so TILLERS defaults to 0 — raise it to see how a tillering cereal (barley, wheat) builds leaf area instead. The blade profile over rank, with blade angle and tillering, shapes how the canopy captures light. The ear starts filling six plastochrons after it forms (around silking) and is the dominant sink thereafter; the harvest organ is the whole ear, grain plus cob. RUE is 3.8 g MJ⁻¹ of intercepted PAR with roots, about 3.5 for the shoot alone — the low end of the 3.5–4.0 typical of maize (Kiniry et al. 2025; see also Lindquist et al. 2005). Illustrative, not a calibrated hybrid.',
  src: `#define PHYLLO 180  [0,180]    {Divergence angle (deg)}
#define IL 0.170        [0.04,0.30] {Internode length (m)}
#define INSERT 38       [10,80]    {Blade insertion (deg)}
#define NLEAF 15        [6,20]     {Leaves on main culm}
#define LMAX 1.00       [0.3,1.5]  {Max blade length (m)}
#define TILLERS 0       [0,4]      {Tillers (0 for grain maize)}
#define EARN 8          [4,14]     {Node bearing the ear}
axiom: S(1,0)

S(n,t) : n <= NLEAF -> !(0.026-0.0007*n)F(IL*smoothstep(1,7,n))[/(PHYLLO*n)&(INSERT)~G(LMAX*exp(-pow((n-8)/5.2,2)))]B(n,t)C(n,t)S(n+1,t)
S(n,t) : n > NLEAF -> F(IL*0.7)E

// tiller release from nodes 2..3 on the main culm only
B(n,t) : t < 1 && n >= 2 && n <= 1+TILLERS -> [/(90*n)&(26)!(0.018)F(IL*0.6)S(1,1)]
B(n,t) : t >= 1 || n < 2 || n > 1+TILLERS ->

// lateral ear on one node of the main culm
C(n,t) : abs(n-EARN) < 0.5 && t < 1 -> [/(200)&(56)!(0.012)F(0.13)&(18)~E(0.26)]
C(n,t) : abs(n-EARN) >= 0.5 || t >= 1 ->

// terminal tassel : branches only, no grain
E -> !(0.005)[&(10)F(0.10)][/(115)&(15)F(0.09)][/(240)&(15)F(0.09)]`,
  cfg: { n: 18, delta: 30, lenScale: 1, widthScale: 1, baseWidth: 0.026,
         growth: true, stemDur: 1.8, leafDur: 2.6, organLag: 6, fruitDur: 16, organScale: 1,
         leafSen: 22, leafDrop: 6, tropismE: 0.005, leafDroop: 0.9, woodyW: 99,
         fspm: true, ground: 'soil', dm: 0.85, tbase: 8, tmean: 21, plasto: 50,
         rad: 19, density: 8.0, k: 0.60, rue: 3.8,
         lma: 45, rhoStem: 150, rhoOrgan: 600, rootShoot: 0.25 }
},
{
  group: 'Crop FSPMs', id: 'tomato', name: 'Solanaceous crop — sympodial with fruit',
  note: 'A tomato-like sympodial crop: three vegetative metamers, then an inflorescence, then a lateral takes over as the new leader — repeated indefinitely. Sympodial growth is why an indeterminate tomato keeps producing trusses at a fixed leaf interval. Each truss carries eight fruits that fill over 20 plastochrons, so many trusses grow at once and the fruits dominate demand. Fruit dry-matter content is 6 %, so fresh yield is large relative to dry matter. Illustrative, not a calibrated cultivar.',
  src: `#define PHYLLO 137.5 [0,180]  {Divergence (deg)}
#define IL 0.075     [0.03,0.15] {Internode length (m)}
#define NVEG 3       [1,6]       {Leaves between trusses}
#define INSERT 52    [20,85]     {Leaf insertion (deg)}
axiom: !(0.013)S(1)

S(n) : n <= NVEG -> F(IL)[/(PHYLLO*n)&(INSERT)L(min(1,0.4+0.12*n))]S(n+1)
S(n) : n > NVEG  -> F(IL*0.8)[&(70)/(90)T(0)]/(90)[&(18)!(0.011)S(1)]

// truss : a row of fruits
T(k) : k < 4 -> !(0.005)&(9)F(0.030)[&(74)/(80)~F(0.064-0.003*k)][&(74)/(260)~F(0.064-0.003*k)]T(k+1)

---- interpretation ----
L(s) -> !(0.0035)F(0.078*s)[+(60)~S(0.205*s)][-(60)~S(0.205*s)]F(0.075*s)[+(54)~S(0.235*s)][-(54)~S(0.235*s)]F(0.072*s)~S(0.280*s)`,
  cfg: { n: 32, delta: 30, lenScale: 1, widthScale: 1, baseWidth: 0.013,
         growth: true, stemDur: 1.7, leafDur: 2.5, fruitDur: 20, organScale: 1,
         leafSen: 24, leafDrop: 6, tropismE: 0.003, leafDroop: 0.6, woodyW: 99,
         fspm: true, ground: 'soil', dm: 0.060, tbase: 10, tmean: 21, plasto: 30,
         rad: 17, density: 3.0, k: 0.72, rue: 2.0,
         lma: 35, rhoStem: 90, rhoOrgan: 1000, rootShoot: 0.2 }
}
];

const DEFAULT_CFG = {
  n: 6, delta: 22.5, step: 1, lenScale: 1, widthScale: 1, baseWidth: 0.5,
  sizeMul: 1, widthMul: 1,                 // the user's multipliers, on top of the preset's scales
  widthDecay: 0.707, taper: 0.9, organScale: 1, growth: true,
  stemDur: 1.4, leafDur: 2.0, fruitDur: 5, leafSen: 0, leafDrop: 3,
  leafDroop: 0.4, jitter: 0.7, pipeModel: false, fspm: false, ground: 'turf',
  rad: 17, extraTime: 0, lma: 40, rhoStem: 100, rhoOrgan: 1000, rootShoot: 0.25, reserveCap: 0.2,
  dm: 0.21, tbase: 4, tmean: 17, plasto: 42, view2d: false, pipeExp: 2, woodyW: 0.018,
  tropism: [0, -1, 0], tropismE: 0.0, density: 5, k: 0.7, rue: 3.0,
  groundCut: false
};
