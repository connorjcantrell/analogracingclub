// The Format subsections on the About page, in page order: the id each
// heading carries and its title. Each one has a shareable address at
// /format/<id> (so /format/heat-and-feature), which lands on /about#<id>.
export const FORMAT_SECTIONS = [
  ['qualifying', 'Open Qualifying'],
  ['heat-and-feature', 'Heat and Feature'],
  ['feature-points', 'Feature Points'],
  ['the-math', 'The Math'],
];
// The format once had two variants with a section each. Links to them still
// work: they land on the section that replaced both.
export const FORMER_SECTIONS = { standard: 'heat-and-feature', long: 'heat-and-feature' };
export const formatSectionLink = (id) => `/format/${id}`;
