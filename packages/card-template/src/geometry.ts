/// Card geometry, taken from the KODE ID Card Generator page (`kode-id-card-generator (13).html`),
/// which is the source of truth for the printed card.
///
/// Everything is in millimetres. The SVG viewBox works in tenths of a millimetre, so a
/// measurement in mm times 10 is a viewBox unit; that keeps the numbers whole and readable.

/// CR80 portrait: the standard plastic card size every card printer expects.
export const CARD_WIDTH_MM = 54;
export const CARD_HEIGHT_MM = 85.6;
/// Printed area beyond the trim line, so no white edge appears after cutting.
export const BLEED_MM = 1;

export const PAGE_WIDTH_MM = CARD_WIDTH_MM + 2 * BLEED_MM;
export const PAGE_HEIGHT_MM = CARD_HEIGHT_MM + 2 * BLEED_MM;

/// Inner padding of the front face.
export const PADDING_X_MM = 3.1;
export const PADDING_TOP_MM = 5;
export const PADDING_BOTTOM_MM = 4;

/// The photo area: 47 x 50 mm in the original design, expressed as a ratio so it scales with the
/// card's padding.
export const PHOTO_RATIO_WIDTH = 47;
export const PHOTO_RATIO_HEIGHT = 50;

/// Type sizes in points, and the logo height in millimetres, as the generator's print defaults.
export const JOB_TITLE_SIZE_PT = 5.5;
export const NAME_SIZE_PT = 13;
export const EMPLOYEE_ID_SIZE_PT = 7;
export const LOGO_HEIGHT_MM = 2.5;

/// Letter spacing in points: the job title is tracked out, the name slightly tightened.
export const JOB_TITLE_TRACKING_PT = 0.4;
export const NAME_TRACKING_PT = -0.2;

/// 1 pt = 1/72 inch = 0.352778 mm, so one point is 3.52778 viewBox units.
export const PT_TO_VIEWBOX = 3.52778;
export const MM_TO_VIEWBOX = 10;

/// Version of this layout. It is stored on every request, so a card printed today can be
/// reproduced exactly even after the template changes.
export const CARD_TEMPLATE_VERSION = '3-generator-13';
