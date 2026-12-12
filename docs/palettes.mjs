// Swatches follow the packed reference order: T, C, A, G, then unknown (N).
export const paletteGroups = {
  Originals: {
    Afterglow: ["#657aff", "#ff7182", "#62ffdb", "#ffdf69", "#354158"],
    "Field notes": ["#d88056", "#649eae", "#94b882", "#e6c269", "#53625e"],
    Ultraviolet: ["#eb71aa", "#6cbcd3", "#a58ee8", "#edb773", "#53606a"],
    "High contrast": ["#ef7545", "#4095c4", "#e5ce48", "#9673b7", "#777777"],
  },
  "Land & sea": {
    "Alpine lake": ["#f3e4b5", "#24476d", "#73d0cf", "#628453", "#757b80"],
    "Desert bloom": ["#be5537", "#71496f", "#9aba83", "#f3c169", "#665c54"],
    Kelp: ["#efa357", "#124e58", "#729445", "#b9e4c2", "#494f53"],
    "Lava field": ["#f05b35", "#372f46", "#edb446", "#919dad", "#595657"],
    "Tide pool": ["#f19491", "#227c91", "#53cfad", "#ebdab1", "#616975"],
    Wildflowers: ["#b55583", "#7877c6", "#bfd76b", "#f7cc54", "#625e67"],
  },
  Vivid: {
    Arcade: ["#fc398a", "#2164e8", "#b5f442", "#ffbd32", "#504f65"],
    Aurora: ["#a37aee", "#34439a", "#42efaa", "#a6e9ff", "#555768"],
    "Neon reef": ["#ff9652", "#3b82e1", "#46d6bb", "#ef5a9e", "#2d3340"],
    Plasma: ["#f54c61", "#59248f", "#ffdc48", "#fa922f", "#565360"],
    "Signal flags": ["#df3540", "#1455a0", "#f8f4da", "#f6c12b", "#65707b"],
    "Sour candy": ["#fa73bd", "#54cbea", "#f0f97a", "#a36be5", "#626272"],
  },
  "Paper & ink": {
    Bauhaus: ["#d83a2f", "#2456a1", "#edba35", "#272b30", "#90908b"],
    "Botanical print": ["#955466", "#536d48", "#ede3bd", "#bd893b", "#74716d"],
    Letterpress: ["#90404a", "#387c80", "#c5a347", "#f0e2c4", "#605c5a"],
    Porcelain: ["#c4543f", "#264683", "#a2cce2", "#fff0d5", "#737581"],
    Risograph: ["#f05490", "#3157ac", "#70ceb0", "#ffa347", "#4b4a54"],
    Woodblock: ["#bc6241", "#293f4d", "#a3ad79", "#ebc8a0", "#68625e"],
  },
  Tonal: {
    Amber: ["#ef9b30", "#774320", "#ffe2a0", "#bf680f", "#5b5d60"],
    Amethyst: ["#9e71ce", "#483367", "#f2dcff", "#c899eb", "#696571"],
    Cyanotype: ["#548cbb", "#173663", "#edf3e8", "#a7cddd", "#73777d"],
    Ember: ["#e46a36", "#81353a", "#ffdba4", "#f4a85f", "#545258"],
    Fern: ["#7caa62", "#254d42", "#e5efae", "#b2d68c", "#656968"],
    Graphite: ["#969696", "#282828", "#f2f2f2", "#c4c4c4", "#626262"],
  },
};
export const palettes = Object.assign({}, ...Object.values(paletteGroups));
