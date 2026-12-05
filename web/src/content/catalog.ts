import { contentIndex } from 'virtual:content'

import { buildCatalog } from '../progress/catalog'

/** Question and lesson ids from the built content, for the progress rules. */
export const contentCatalog = buildCatalog(contentIndex)
