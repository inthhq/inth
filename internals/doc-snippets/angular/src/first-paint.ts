// #region docs:first-paint title="scripts/first-paint.ts"
import { addFirstPaint } from '@inth/angular/first-paint';

/**
 * Runs after `ng build`. Adds the early `/v1/consent/init` script and the
 * stock banner to the page the build wrote. Reads INTH_PROJECT_URL from
 * the environment or `.env`.
 */
const result = await addFirstPaint({ outputPath: 'dist/my-app/browser' });

console.log(
	`${result.file}: static banner ${result.staticBanner ? 'added' : 'skipped'}`
);
// #endregion docs:first-paint
