// Block Industry's moulds: the shapes for Hard and Wizard, each drawn with one way to fill it. A letter is a block, "o" a stone that never
// moves, "." outside the shape. The rules read the blocks straight from the drawing (./blockindustry-puzzles.ts), so adding a puzzle is
// adding a drawing. Blocks are 3 to 5 squares. Our own shapes and our own answers, in the order they're played.
export type Mould = { name: string; rows: readonly string[] };

export const HARD_MOULDS: readonly Mould[] = [
  { name: "The bucket", rows: ["AAABCCC", "AoABDDD", ".EBBBF.", ".EGGFF.", ".EGGFF."] },
  { name: "The cooking pot", rows: [".AAABC.", "DoEBBCC", "DEEBBCC", "DFFGGHH", ".FFGGH."] },
  { name: "The stool", rows: ["AABBBCC", "AoDDCCC", ".EEDFF.", ".EDDoF.", "GEE.FFH", "GG...HH"] },
  { name: "The fish", rows: ["..AABB...", ".AAABBC.C", "DDEEEBCCC", "DDFoGHHII", ".FFFGoH.I", "..FGGG..."] },
  { name: "The canoe", rows: ["A.......B", "AA.....CB", "AADDEECCB", ".DDFEEGG.", ".DoFEoHG.", "..FFFHH.."] },
  { name: "The shirt", rows: ["AAA.B.CCC", "DDEBBBFFC", "DDEEBGoFC", ".DHHGGII.", "..HHoII..", "..JJKIK..", "..JJKKK.."] },
  { name: "The house", rows: ["....A....", "...BAA...", "..CBBAA..", ".DCCBBEE.", "DDoCCoEFF", ".GGGHHHF.", ".IGJHKKK.", ".IGJHKLL.", ".IJJJKLL."] },
  { name: "The mango tree", rows: ["..AABCC..", ".AAABCDD.", "EEBBBCCDD", "EoFGGGHHD", ".FFoIIHH.", "...III...", "...JJK...", "..JJJKK.."] },
  { name: "The water tank", rows: ["AABBBCDDD", "EAAoCCCDD", "EEAFFCGGG", "HHoFFFIGG", ".HH...II.", ".JH...II.", ".JJKKKoL.", ".JJ...LL."] },
  { name: "The keke", rows: ["..AABCCC.", ".DAABBCC.", "DDE..BBFF", "GoE..HHFI", "GEEEHHIII", "GGGoHJoJI", ".KKK.JJJ."] },
  { name: "The heart", rows: [".AAB.CCC.", "DAABBoCEE", "DDFoFGCEE", "DDFFFGoHH", ".IIGGGHH.", "..IJJJH..", "...KKK..."] },
  { name: "The market stall", rows: ["AAABBCDEE", "FFFoBCDDE", "FG.CCC.DD", "FG.....Ho", "GGGIIHHHJ", "KKLLIIMHJ", "oKLLLIMMJ", "KK.....MM"] },
];

export const WIZARD_MOULDS: readonly Mould[] = [
  { name: "The crown", rows: ["A...B...C", "AA.DBB.EC", "FFDDoBBEC", "FGDDHHHEI", "oGGoHHIII", "JJJKKLLoI", ".JJKKLLL."] },
  { name: "The eagle", rows: ["A.......B", "AA.CCC.BB", "DoEEoFFFo", "DDEEGFHHH", "DDIoGFHoH", ".IIIGJJJ.", "..IKLJJ..", "...KLL...", "..KKKLL.."] },
  { name: "The talking drum", rows: [".AAABBCC.", "DoAABBCEE", "DDFFoGGEE", ".HHFFGGE.", "..HHFIG..", "...HII...", "..JJoKK..", ".JJJKKLL.", "MMNNKOLLL", "MMNNoOPPP", ".MQQQOOO."] },
  { name: "The shekere", rows: ["...ABB...", "...ABC...", "...AoC...", "..DEECF..", ".DDEEFFG.", "DDHHHFFGG", "IIHoJJJoK", "IIHLMJJKK", ".ILLMoKK.", "..LLMMM.."] },
  { name: "The palm tree", rows: ["AA.BBC.DD", "AAABBCCDD", "EEoFBoCCo", "oEFFGGHHH", "EE.IoG.HH", "...III...", "...IJK...", "..JJJKL..", ".MMMJKLL."] },
  { name: "The lorry", rows: ["AABBCD...", "EABBCDDD.", "EEEoCDoFF", "EoGGHHIIF", "JJGGGHKII", "JJLoHHKoI", ".JLL.KKK."] },
  { name: "The kettle", rows: ["...AAA....", "..BBoAC...", ".DoBEACFF.", "GDDEEoCFFF", "GoHHIIJoJ.", "GHHHIIJJJ.", "KKKLoLMMM.", ".KKLLLMM.."] },
  { name: "The gate", rows: ["..AAABB..", ".CCoBBDD.", "EECFBoDDD", "oEFFGGGHH", "IFF...GHo", "IJJ...GHH", "IJJ...KKK", "LLLMMNoNK", "LLMMMNNNK"] },
  { name: "The palace", rows: ["....A....", "B..AAC..D", "BB.EoC.DD", "BBEEFCDDG", "HHoFFIIoG", "oHJJoIIIG", "HHJJKKKLo", "MMJNNNKLL", "MMMN.NKLL"] },
  { name: "The butterfly", rows: ["AAA...BBB", "CCADDEEFF", "CCADDEoFF", ".CGGoHII.", "..GGJHI..", ".KKoJHHH.", "LKKJJJMoN", "LKoOOOMNN", "LLL...MNN"] },
  { name: "The flat", rows: ["AABBBCDDE", "AFFoBCDDE", "AAFGBCEEE", "HHHGoIIJJ", "HHKGIIIJJ", "LoKMMMNNN", "LKKKMMoNN", "LLL...OOO"] },
  { name: "The bridge", rows: ["AABBCCCDD", "AABBoCCoD", "oEEBFFFDD", "EEE.F.GGG", "HH..F..IJ", "oHHKLMMIJ", "NNHKLMoIJ", "NKKKLLLOo", "NN.....OO"] },
];
