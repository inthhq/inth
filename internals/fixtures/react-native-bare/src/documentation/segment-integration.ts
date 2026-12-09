// #region docs:rn-segment-integration title="segment-consent.ts"
import { connectSegment } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	SegmentCategoryMapping,
	SegmentClient,
} from '@inth/react-native/integrations';

export const connectAppSegment = (
	segment: SegmentClient,
	categoryMapping: SegmentCategoryMapping,
	onError: (error: unknown) => void
): ConsentIntegration => connectSegment(segment, { categoryMapping, onError });
// #endregion docs:rn-segment-integration
