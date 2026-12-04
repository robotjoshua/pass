/**
 * @name Dither
 * @what Reduces the picture to a few shades and fakes the missing ones with
 *       a pattern of dots, the look of early computer graphics and
 *       one-colour print. The pattern can be a fine checker, clusters of
 *       dots, plain noise or blue noise, which is as even as a checker
 *       without its grid.
 * @how  The picture is first cut into square blocks, and the pixels in each
 *       block are averaged, so a fine line moving across a block shifts its
 *       shade a little at a time instead of all at once. Each block's colour
 *       is then rounded to the nearest of a small number of levels, but before
 *       rounding, a small offset is added that depends on where the block
 *       is. That offset tips neighbouring blocks to round different ways, so
 *       an in-between shade becomes a pattern that mixes the two nearest
 *       levels. The offsets come from a small repeating grid of numbers
 *       called a threshold matrix, or from random noise, and which one is
 *       used decides the look of the pattern. Blue noise is a matrix too:
 *       one made so that its numbers are scattered like noise, yet any two
 *       close in value still sit far apart.
 * @interview Ordered dithering adds a threshold from a repeating matrix to
 *            each pixel before quantising, which trades colour depth for a
 *            spatial pattern the eye averages back out. The Bayer matrix is
 *            built from the bits of the pixel's position, so one function
 *            gives every size.
 */

#include "noise.glsl"

// The size of one block, in pixels. Larger makes the pattern easier to see.
uniform float uPixelSize; // @ui label="Pixel size" group="Dither" min=1 max=12 step=1 default=3

// How many shades each channel may use. Two is pure on or off.
uniform int uLevels; // @ui label="Levels" group="Dither" min=2 max=8 default=2

// Which pattern the in-between shades are drawn with. The three Bayer
// patterns are checkers that spread their dots as evenly as they can, in a
// repeating grid 2, 4 or 8 blocks wide: the wider the grid, the more shades
// it can fake and the finer it looks. Dots grows a round dot in each grid,
// the way print does. Noise scatters them with no grid at all, which leaves
// clumps and gaps. Blue noise scatters them too, but keeps them apart.
uniform int uDitherPattern; // @ui label="Pattern" group="Dither" options="Bayer 2x2,Bayer 4x4,Bayer 8x8,Dots,Noise,Blue noise" default=1

// How strong the pattern is. 0 rounds to the nearest level with no pattern.
uniform float uPatternAmount; // @ui label="Amount" group="Dither" min=0 max=1 step=0.01 default=1

// When on, the picture is reduced to brightness and drawn in two colours.
uniform bool uTwoColor; // @ui label="Two colour" group="Ink" default=true

// The colour used for the dark end in two-colour mode.
uniform vec3 uInkColor; // @ui label="Ink" group="Ink" default=#14161a

// The colour used for the light end in two-colour mode.
uniform vec3 uPaperColor; // @ui label="Paper" group="Ink" default=#e8e4da

// The places of Dots, Noise and Blue noise in the Pattern menu, counted
// from 0. The three Bayer patterns come before them.
const int DOTS = 3;
const int NOISE = 4;
const int BLUE_NOISE = 5;

// The matrix for Dots: the numbers 0 to 15 in a 4 by 4 grid, arranged
// outward from the middle. The four middle cells come first, then the eight
// along the sides, then the corners, and each number sits across the grid
// from the one before it. Used as thresholds, they make a dark dot in the
// middle of the grid that shrinks evenly as the shade gets lighter.
const float DOT_ORDER[16] = float[16](
  12.0, 4.0, 8.0, 14.0,
  10.0, 0.0, 2.0, 7.0,
  6.0, 3.0, 1.0, 11.0,
  15.0, 9.0, 5.0, 13.0
);

// The matrix for Blue noise: the numbers 0 to 1023 in a 32 by 32 grid. Like
// a Bayer matrix, any two numbers close in value sit far apart, so a flat
// shade becomes evenly spread dots. Unlike one, the dots line up in no rows,
// columns or diagonals, so the eye finds no grid in them. "Blue" is borrowed
// from light: blue light is the fast-changing end of the spectrum, and this
// noise has only fast changes from block to block, with no slow drift from
// clump to gap.
//
// The numbers were worked out ahead of time with the void-and-cluster method
// (Robert Ulichney, 1993). It starts from a few dots, and keeps moving the
// one in the tightest cluster to the middle of the largest gap until they
// are evenly spread. It then numbers the cells: counting down as it takes
// the dots away, most crowded first, and counting up as it fills the rest,
// emptiest gap first. "Crowded" is measured with a blur that wraps round the
// edges of the grid, which is why the grid repeats with no seam. It does
// repeat, every 32 blocks, which a careful eye can find in a large flat
// area. A larger grid would hide that better and make this file longer.
const int BLUE_ORDER[1024] = int[1024](
  712, 535, 91, 799, 11, 339, 831, 237, 32, 443, 280, 942, 601, 414, 111, 954, 22, 500, 322, 1008, 776, 274, 936, 595, 223, 309, 854, 401, 760, 193, 979, 604,
  313, 955, 463, 607, 891, 512, 759, 400, 907, 641, 796, 46, 724, 185, 852, 294, 579, 908, 402, 61, 644, 465, 368, 73, 959, 510, 140, 557, 67, 818, 450, 21,
  222, 753, 139, 264, 421, 197, 655, 117, 537, 188, 337, 560, 921, 359, 659, 451, 791, 157, 728, 255, 866, 132, 754, 671, 418, 813, 705, 986, 281, 670, 361, 874,
  642, 394, 915, 676, 989, 60, 865, 275, 1010, 730, 884, 137, 483, 74, 1019, 233, 95, 649, 490, 967, 573, 216, 918, 538, 261, 28, 355, 203, 470, 898, 156, 519,
  100, 836, 30, 551, 315, 741, 590, 371, 482, 1, 420, 677, 284, 763, 521, 832, 377, 928, 308, 80, 419, 827, 334, 113, 1023, 643, 885, 597, 750, 83, 574, 1011,
  299, 477, 232, 804, 155, 440, 950, 96, 826, 617, 228, 840, 953, 180, 610, 15, 703, 561, 173, 782, 633, 6, 704, 462, 785, 165, 429, 54, 960, 256, 416, 771,
  927, 711, 614, 362, 906, 525, 238, 695, 182, 976, 326, 540, 51, 428, 338, 975, 257, 855, 456, 1007, 245, 530, 929, 206, 577, 307, 710, 533, 342, 853, 683, 179,
  388, 62, 983, 123, 720, 25, 811, 352, 502, 738, 116, 800, 653, 916, 725, 498, 138, 390, 49, 693, 343, 870, 98, 378, 964, 833, 105, 778, 168, 621, 3, 511,
  584, 262, 861, 422, 568, 292, 938, 603, 65, 911, 393, 475, 268, 103, 225, 817, 664, 923, 772, 572, 134, 434, 742, 654, 24, 478, 240, 997, 449, 910, 289, 821,
  106, 692, 491, 195, 828, 648, 142, 437, 252, 663, 200, 1005, 606, 881, 553, 29, 327, 468, 199, 288, 805, 987, 231, 527, 293, 882, 687, 372, 558, 93, 713, 1003,
  174, 788, 320, 965, 79, 392, 1018, 751, 864, 536, 777, 38, 331, 743, 407, 990, 598, 104, 968, 634, 496, 82, 615, 925, 768, 164, 586, 39, 868, 218, 345, 435,
  619, 933, 20, 544, 735, 217, 513, 14, 312, 136, 385, 846, 175, 495, 125, 279, 863, 737, 370, 13, 843, 406, 183, 360, 72, 425, 949, 323, 744, 630, 944, 528,
  278, 374, 669, 447, 902, 287, 690, 887, 613, 945, 697, 460, 629, 931, 808, 686, 215, 522, 894, 698, 239, 957, 716, 823, 507, 672, 801, 184, 464, 118, 807, 44,
  722, 860, 211, 114, 810, 576, 161, 375, 479, 241, 63, 984, 270, 8, 570, 347, 68, 441, 163, 316, 552, 455, 36, 297, 1016, 112, 277, 546, 991, 387, 247, 899,
  141, 426, 587, 969, 353, 48, 996, 774, 94, 820, 563, 351, 762, 192, 423, 1021, 829, 660, 941, 797, 107, 679, 900, 583, 209, 638, 886, 23, 662, 775, 582, 476,
  1012, 57, 761, 258, 503, 739, 431, 273, 636, 920, 145, 444, 888, 645, 727, 122, 539, 286, 40, 591, 1000, 346, 152, 408, 757, 466, 369, 815, 311, 78, 198, 691,
  555, 341, 838, 666, 153, 605, 862, 196, 509, 700, 290, 794, 90, 508, 302, 896, 213, 764, 493, 403, 224, 773, 531, 877, 58, 946, 159, 523, 974, 445, 914, 291,
  878, 194, 472, 76, 939, 314, 2, 958, 379, 66, 1009, 602, 229, 972, 35, 609, 383, 980, 171, 640, 848, 0, 272, 656, 332, 589, 249, 684, 127, 624, 787, 10,
  736, 646, 982, 380, 779, 457, 707, 545, 822, 181, 486, 358, 709, 411, 798, 469, 869, 55, 699, 324, 924, 439, 733, 981, 121, 851, 766, 389, 867, 230, 365, 515,
  405, 109, 265, 549, 178, 889, 248, 131, 626, 745, 905, 17, 871, 167, 667, 119, 271, 543, 812, 130, 517, 89, 564, 187, 413, 492, 19, 952, 87, 578, 995, 149,
  922, 596, 849, 702, 34, 631, 409, 992, 325, 433, 226, 571, 304, 516, 956, 349, 628, 932, 391, 219, 1004, 803, 354, 901, 616, 721, 298, 550, 436, 701, 283, 770,
  243, 85, 427, 328, 966, 802, 526, 56, 841, 92, 674, 985, 758, 71, 830, 186, 734, 86, 487, 752, 620, 263, 688, 37, 236, 1015, 151, 793, 202, 842, 45, 485,
  668, 1022, 749, 494, 227, 124, 296, 767, 585, 937, 481, 135, 399, 246, 575, 454, 999, 251, 856, 26, 432, 143, 858, 471, 769, 373, 651, 935, 330, 627, 903, 356,
  554, 204, 64, 875, 588, 904, 680, 395, 169, 253, 350, 806, 635, 930, 696, 12, 384, 547, 678, 340, 970, 532, 319, 926, 129, 562, 47, 474, 102, 524, 166, 795,
  934, 321, 650, 162, 366, 461, 16, 1006, 497, 708, 895, 31, 518, 148, 329, 890, 792, 128, 909, 190, 786, 665, 88, 599, 415, 819, 266, 857, 726, 1001, 412, 5,
  458, 844, 534, 789, 947, 717, 235, 625, 872, 81, 594, 295, 1020, 442, 746, 207, 608, 300, 448, 592, 53, 254, 951, 715, 205, 988, 675, 357, 208, 593, 282, 718,
  97, 234, 404, 41, 285, 120, 816, 333, 150, 382, 780, 210, 681, 839, 59, 504, 961, 77, 732, 1013, 506, 397, 834, 310, 18, 520, 144, 452, 883, 84, 948, 637,
  879, 740, 998, 682, 600, 488, 978, 566, 729, 473, 971, 542, 115, 367, 259, 657, 396, 845, 221, 348, 876, 158, 565, 453, 790, 611, 940, 43, 765, 514, 376, 172,
  306, 480, 154, 344, 837, 201, 398, 50, 267, 917, 7, 424, 880, 580, 919, 781, 147, 556, 689, 4, 622, 756, 99, 897, 242, 381, 835, 317, 661, 220, 825, 559,
  963, 27, 567, 912, 75, 747, 893, 652, 809, 189, 618, 303, 748, 176, 459, 42, 977, 276, 467, 943, 305, 214, 994, 639, 69, 723, 170, 569, 1014, 430, 52, 673,
  410, 783, 647, 250, 446, 541, 301, 110, 484, 363, 850, 685, 70, 1002, 318, 632, 386, 755, 101, 824, 417, 706, 501, 336, 438, 973, 489, 269, 108, 731, 892, 260,
  859, 191, 364, 1017, 694, 160, 962, 581, 719, 993, 133, 499, 244, 814, 529, 714, 212, 873, 612, 177, 548, 33, 847, 146, 784, 658, 9, 913, 623, 335, 505, 126
);

// How much each channel adds to perceived brightness.
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

// The most reads across one side of a block. Each read takes in two pixels,
// and Pixel size goes up to 12, so 6 reads cover the widest block.
const int MAX_BLOCK_READS = 6;

// The average colour of the block whose bottom-left corner is at `corner`,
// in pixels, and which is `size` pixels across.
//
// Reading only the block's middle pixel would make a thin line, such as an
// edge or a hair moving through the picture, count fully while it covers
// that pixel and not at all a moment later, so whole rows of blocks would
// flip at once. The average lets each pixel count for its share instead.
//
// A read halfway between two pixels returns their average for free, because
// the texture is read with linear filtering. Reading at the shared corner of
// four pixels therefore averages a 2 by 2 square in one read, which cuts the
// cost to a quarter.
//
// The values averaged are display values, not amounts of light. The pattern
// that replaces the block is judged by how many of its dots are light, so a
// block that is half white pixels should become a pattern that is half white
// dots, and averaging display values gives exactly that.
vec3 blockAverage(vec2 corner, float size) {
  // How many reads each side needs: one for every two pixels, rounded up.
  int reads = int(ceil(size * 0.5));

  // The colours added up, and how many pixels they stand for.
  vec3 total = vec3(0.0);
  float pixels = 0.0;

  for (int row = 0; row < MAX_BLOCK_READS; row++) {
    // Stop once the block's height is covered.
    if (row >= reads) break;

    // The first of the two pixel rows this read covers, from the block's bottom.
    float rowStart = float(row) * 2.0;

    // How many rows it covers: 2, or 1 for the last row of an odd-sized block.
    float rowSpan = min(2.0, size - rowStart);

    for (int column = 0; column < MAX_BLOCK_READS; column++) {
      // Stop once the block's width is covered.
      if (column >= reads) break;

      // The first of the two pixel columns this read covers.
      float columnStart = float(column) * 2.0;

      // How many columns it covers, the same way as the rows.
      float columnSpan = min(2.0, size - columnStart);

      // The middle of the pixels this read covers: the corner they share, or
      // the middle of a single pixel at an odd edge.
      vec2 middle = corner + vec2(columnStart + columnSpan * 0.5, rowStart + rowSpan * 0.5);

      // How many pixels the read stands for: 4, 2, or 1 in the last corner.
      float weight = columnSpan * rowSpan;

      // Add the read, counted once for each pixel it stands for.
      total += texture(uInput, middle / uResolution).rgb * weight;
      pixels += weight;
    }
  }

  // Share the total out over the pixels.
  return total / pixels;
}

// The Bayer threshold for the block at `place`, between 0 and 1. The grid
// it repeats in has been doubled in size `doublings` times: once for 2 by 2,
// twice for 4 by 4, three times for 8 by 8.
//
// A Bayer matrix holds each number from 0 up once, arranged so that any two
// close in value sit far apart. Used as thresholds, they turn a flat shade
// into the most evenly spread pattern of dots possible. The smallest is
//
//   0 2
//   3 1
//
// and each larger one is four copies of the one before, with every number
// multiplied by 4 and then 0, 2, 3 or 1 added to the whole copy, following
// the same small pattern. That rule can be run backwards from a position:
// each binary digit of the column and row says which quarter the block is
// in at one size, and so which of 0, 2, 3 or 1 to add.
float bayer(ivec2 place, int doublings) {
  // The block's number in the matrix, built up two binary digits at a time.
  int rank = 0;

  for (int digit = 0; digit < doublings; digit++) {
    // This digit of the column and of the row: 0 or 1 each. Together they
    // name one of the four quarters.
    int across = (place.x >> digit) & 1;
    int up = (place.y >> digit) & 1;

    // The number for that quarter, from the small pattern above: 0 at the
    // bottom left, 2 beside it, 3 above it and 1 diagonally across. The ^
    // is "one or the other but not both".
    int quarter = (across ^ up) * 2 + up;

    // Make room for it by multiplying what is there by 4, then add it. The
    // last digit of the position is handled first and so ends up multiplied
    // the most: neighbouring blocks get numbers that are far apart.
    rank = rank * 4 + quarter;
  }

  // How many cells the matrix has: 4, 16 or 64. Shifting 1 left by a number
  // doubles it that many times.
  int cells = 1 << (2 * doublings);

  // Scale the number to sit evenly between 0 and 1. Adding half a step
  // centres the thresholds so none is exactly 0 or 1.
  return (float(rank) + 0.5) / float(cells);
}

void main() {
  // Which block this pixel is in. gl_FragCoord is the pixel's position in
  // real pixels, so blocks are the same size whatever the frame size.
  vec2 block = floor(gl_FragCoord.xy / uPixelSize);

  // The block's average colour, worked out the same way by every pixel in
  // it, so the whole block gets one colour.
  vec3 color = blockAverage(block * uPixelSize, uPixelSize);

  // In two-colour mode, work with brightness alone. Luminance is the
  // perceived brightness as a single number.
  if (uTwoColor) {
    color = vec3(dot(color, LUMA_WEIGHTS));
  }

  // The block's column and row as whole numbers.
  ivec2 place = ivec2(block);

  // The block's threshold, between 0 and 1, from the chosen pattern.
  float threshold;
  if (uDitherPattern == NOISE) {
    // A random number for each block. It stays the same from frame to frame
    // because it depends only on where the block is. A threshold of exactly
    // 1 would lift pure black to the next level, so it is kept just under.
    threshold = min(hash(block), 0.999);
  } else if (uDitherPattern == BLUE_NOISE) {
    // The block's place within the repeating 32 by 32 grid. "& 31" keeps
    // the last five binary digits, which is the remainder after dividing by
    // 32. The number found there is scaled to sit evenly between 0 and 1,
    // with half a step added so that none is exactly 0 or 1.
    threshold = (float(BLUE_ORDER[(place.y & 31) * 32 + (place.x & 31)]) + 0.5) / 1024.0;
  } else if (uDitherPattern == DOTS) {
    // The block's place within the repeating 4 by 4 grid. "& 3" keeps the
    // last two binary digits, which is the remainder after dividing by 4.
    // The matrix is then read and scaled the same way as a Bayer one.
    threshold = (DOT_ORDER[(place.y & 3) * 4 + (place.x & 3)] + 0.5) / 16.0;
  } else {
    // The menu lists the Bayer sizes in order from 0, so the place in the
    // menu plus one is how many times the grid has been doubled.
    threshold = bayer(place, uDitherPattern + 1);
  }

  // With the pattern turned down, every block uses the middle threshold,
  // which is ordinary rounding.
  threshold = mix(0.5, threshold, uPatternAmount);

  // How many steps there are between the darkest and lightest level.
  float steps = float(uLevels - 1);

  // Scale the colour so each level is a whole number, add the threshold and
  // drop the fraction. A shade 30% of the way to the next level rounds up in
  // 30% of the blocks, which is what makes the pattern read as that shade.
  color = floor(color * steps + threshold) / steps;

  // In two-colour mode, use the result to pick between ink and paper.
  if (uTwoColor) {
    color = mix(uInkColor, uPaperColor, color.r);
  }

  // Write the result, fully opaque.
  fragColor = vec4(color, 1.0);
}
