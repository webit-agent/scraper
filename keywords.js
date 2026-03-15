/**
 * Keywords grouped by category.
 * Each keyword will be searched on the Facebook Ad Library
 * to extract shop/store links from active ads.
 */
const KEYWORDS = {
  baby: [
    "baby monitor",
    "baby carrier",
    "baby sleep",
    "newborn essentials",
    "baby teether",
    "infant formula",
    "diaper bag",
    "baby swing",
    "stroller",
    "baby nail trimmer",
  ],
  dog: [
    "bed dogs",
    "dog harness",
    "dog water bottle",
    "dog toy",
    "dog grooming",
    "puppy training",
    "dog dental",
    "dog food",
    "pet camera",
    "dog seat cover",
  ],
  household: [
    "time saving kitchen",
    "kitchen gadget",
    "closet organizer",
    "cordless vacuum",
    "steam mop",
    "food sealer",
    "smart home device",
    "air purifier",
    "robot vacuum",
    "drawer organizer",
  ],
  fitness: [
    "resistance bands",
    "home gym equipment",
    "yoga mat",
    "massage gun",
    "foam roller",
    "fitness tracker",
    "jump rope",
    "ab roller",
    "pull up bar",
    "protein shaker",
  ],
  beauty: [
    "jade roller",
    "gua sha tool",
    "led face mask",
    "hair growth serum",
    "eyebrow lamination",
    "lash serum",
    "facial steamer",
    "nail lamp",
    "pore vacuum",
    "scalp massager",
  ],
};

module.exports = KEYWORDS;
