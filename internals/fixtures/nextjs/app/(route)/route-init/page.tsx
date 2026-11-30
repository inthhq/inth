import { Demo } from '@/components/demo';

const Page = () => (
	<Demo>
		The browser asks this app&apos;s own route, <code>/api/inth-route</code>,
		for the policy and sends its saves there. The route forwards them to the
		backend.
	</Demo>
);

export default Page;
