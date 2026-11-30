import { LoaderAudit } from './audit';

const Page = async ({
	searchParams,
}: {
	searchParams: Promise<{ variant?: string }>;
}) => {
	const { variant = 'widget' } = await searchParams;
	return <LoaderAudit variant={variant} />;
};
export default Page;
