// ABOUTME: Loads the Technologiestiftung Prettier defaults.
// ABOUTME: Preserves this workspace's indentation and quote style.

import technologiestiftung from "@technologiestiftung/prettier-config";

export default {
	...technologiestiftung,
	proseWrap: "preserve",
};
