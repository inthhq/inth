import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type React from 'react';

import '../globals.css';

export const metadata = {
	description:
		'Inth consent banners and dialogs in different shapes and styles, each next to the code that makes it.',
	title: 'Banner showcase · Inth Demo',
};

/**
 * Root layout for /showcase. It has no consent provider of its own: each
 * example mounts its own InthProvider inside an iframe.
 */
const ShowcaseLayout = ({
	children,
}: Readonly<{ children: React.ReactNode }>) => (
	<html
		lang="en"
		suppressHydrationWarning
	>
		<body
			className={`${GeistSans.variable} ${GeistMono.variable} font-sans antialiased`}
		>
			{children}
		</body>
	</html>
);

export default ShowcaseLayout;
