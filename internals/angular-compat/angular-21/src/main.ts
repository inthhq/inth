import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfig } from './app/app.config';

const bootstrap = async function bootstrap() {
	await bootstrapApplication(App, appConfig);
};

void bootstrap();
