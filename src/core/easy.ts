// One WASM seed per symmetry class of two- and three-fold prints without
// decoys. Scan seeds in ascending order, keeping the first print per class.
// If its answer is already used, advance within that class to a fresh answer.
// Reserve the tutorial first and place it at A-31. test/easy.test.ts checks
// the entire index against an independent enumeration of legal full folds.
export const exampleSeed = 31;
export const easySingle = [
  1, 2, 6, 7, 8, 10, 14, 15, 16, 17, 22, 24, 27, 29, 83, 33, 34, 36, 42, 44, 46, 53, 87, 74, 76, 84,
  101, 111, 134, 177, 31, 185, 219,
] as const;
export const easyDuplex = [
  1, 2, 3, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 20, 21, 22, 24, 28, 29, 193, 33, 36, 37, 38, 39, 41,
  42, 43, 44, 45, 46, 47, 48, 50, 51, 56, 57, 58, 61, 62, 67, 68, 70, 418, 74, 75, 76, 77, 79, 80,
  94, 101, 108, 114, 115, 123, 225, 134, 143, 151, 152, 153, 156, 159, 160, 164, 167, 172, 173, 427,
  177, 180, 198, 205, 206, 213, 254, 259, 263, 271, 291, 299, 366, 312, 324, 1156, 342, 352, 399,
  440, 469, 498, 836, 528, 546, 603, 643, 699, 918, 1096, 1112, 1352, 1664,
] as const;
