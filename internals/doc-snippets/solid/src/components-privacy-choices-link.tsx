// #region docs:components-privacy-choices-link title="src/site-footer.tsx"
import { PrivacyChoicesLink } from '@inth/solid';

export const SiteFooter = () => (
	<footer>
		<nav aria-label="Legal">
			<a href="/privacy">Privacy policy</a>
			<a href="/terms">Terms</a>
			<PrivacyChoicesLink class="footer-link" />
		</nav>
	</footer>
);
// #endregion docs:components-privacy-choices-link
