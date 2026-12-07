// Colour lists copied from the Space L colour configurator on spacenook.sg (2026-12-07).
// Exterior recolours the white frame (L-Pod-Frame-3.png mask); interior recolours the
// felt wall and ceiling panels (L-pod-Internal.png); sofa recolours the sofas.

export const EXTERIORS = [
  ['Charcoal Black', '#19171E'],
  ['Cream White', '#E2E1DF'],
  ['Trending Grey', '#B1B0AF'],
  ['Orangey Orange', '#EF6326'],
  ['Green Turquoise', '#4DA98E'],
  ['Lemon Yellow', '#F7B817'],
  ['Coffee Brown', '#7F6C5C'],
  ['Space Blue', '#114592'],
  ['Baby Pink', '#f2d3d8'],
].map(([name, hex]) => ({ code: '', name, hex }));

export const INTERIORS = [
  ['SN-01', 'Harbour', '#B5B7B5'], ['SN-02', 'Mink', '#A9A8A4'], ['SN-03', 'Camel', '#9C9690'],
  ['SN-04', 'Mahogany', '#736E68'], ['SN-05', 'Sepia', '#A77A5B'], ['SN-06', 'Copper', '#B68151'],
  ['SN-07', 'Bronze', '#9C663C'], ['SN-08', 'Rust', '#604035'], ['SN-09', 'Banana', '#F2E98C'],
  ['SN-10', 'Lemon', '#F3DA53'], ['SN-11', 'Orange', '#F2B558'], ['SN-12', 'Carrot', '#CE5934'],
  ['SN-13', 'Salmon', '#EEB282'], ['SN-14', 'Crimson', '#B52E3D'], ['SN-15', 'Hibiscus', '#A62D48'],
  ['SN-16', 'Maroon', '#663445'], ['SN-17', 'Amethyst', '#9A4B91'], ['SN-18', 'Grape', '#57345C'],
  ['SN-19', 'Sky', '#AFC9EF'], ['SN-20', 'Olympic', '#4D83E4'], ['SN-21', 'Yale', '#3E5799'],
  ['SN-22', 'Sapphire', '#293F79'], ['SN-23', 'Navy', '#202C66'], ['SN-24', 'Prussian', '#202857'],
  ['SN-25', 'Space', '#1D283A'], ['SN-26', 'Lavender', '#727593'], ['SN-27', 'Smoky', '#8A8A97'],
  ['SN-28', 'Seal', '#55606C'], ['SN-29', 'Steel', '#3E4952'], ['SN-30', 'Iron', '#292B2B'],
  ['SN-31', 'Shadow', '#3A3A37'], ['SN-32', 'Black', '#151716'], ['SN-33', 'Pearl', '#E6E8E5'],
  ['SN-34', 'Marble', '#C7CBCB'], ['SN-35', 'Mint', '#73D1AA'], ['SN-36', 'Lime', '#6DCF3C'],
  ['SN-37', 'Seedling', '#86A65C'], ['SN-38', 'Forest', '#287055'], ['SN-39', 'Sacramento', '#143D31'],
  ['SN-40', 'Olive', '#555541'], ['SN-41', 'Pickle', '#73813B'], ['SN-42', 'Turmeric', '#A57D37'],
  ['SN-43', 'Clay', '#9A765D'], ['SN-44', 'Pewter', '#85888B'], ['SN-45', 'Granite', '#454A4F'],
  ['SN-46', 'Brick', '#55595E'], ['SN-47', 'Lead', '#474D50'], ['SN-48', 'Peacock', '#266B7C'],
].map(([code, name, hex]) => ({ code, name, hex }));

export const SOFAS = [
  ['Teddy C-00', '#f9f4ed'], ['Teddy C-01', '#e2d9cd'], ['Teddy C-02', '#e2d9cd'], ['Teddy C-03', '#635749'],
  ['Teddy C-04', '#968b89'], ['Teddy C-05', '#251d1b'], ['Teddy C-06', '#5d5757'], ['Teddy C-07', '#a3a3a3'],
  ['Teddy C-08', '#f4baaa'], ['Teddy C-09', '#8f462e'], ['Teddy C-10', '#ab843d'], ['Teddy C-11', '#dbbb4a'],
  ['Teddy C-12', '#d8d6ad'], ['Teddy C-13', '#656531'], ['Teddy C-14', '#45553b'], ['Teddy C-15', '#567779'],
  ['Teddy C-16', '#50505b'], ['Teddy C-17', '#a27031'], ['Teddy C-19', '#cdc5bd'], ['Teddy C-20', '#bf7c35'],
  ['Teddy C-21', '#c54b7a'], ['Teddy C-22', '#ef8e85'], ['Teddy C-23', '#5d777c'], ['Teddy C-24', '#94af94'],
  ['Teddy C-25', '#92c3b7'], ['Teddy C-26', '#f5dc6f'], ['Teddy C-27', '#b53b2d'], ['Teddy C-28', '#747474'],
  ['Teddy C-29', '#737d74'], ['Teddy C-30', '#e94f46'], ['Teddy C-31', '#fbd685'], ['Teddy C-32', '#c8cd66'],
  ['Teddy C-33', '#a4a45e'], ['Teddy C-34', '#4d6a93'], ['Teddy C-35', '#334d82'], ['Teddy C-36', '#424145'],
  ['Teddy C-37', '#bcb8b5'], ['Teddy C-38', '#5c857e'], ['Teddy C-39', '#668772'], ['Teddy C-40', '#436764'],
  ['Teddy C-41', '#295329'], ['Teddy C-42', '#a9ae3d'], ['Teddy C-43', '#83682e'], ['Teddy C-44', '#efb95c'],
  ['Teddy C-45', '#f5db4f'], ['Teddy C-46', '#ef9634'], ['Teddy C-47', '#de4c44'], ['Teddy C-48', '#9e232c'],
].map(([code, hex]) => ({ code, name: '', hex }));
