# Trail Monitor Tags website and admin restyle

Attach the Brand folder to your coding assistant and paste the instructions below.

---

Restyle the existing Trail Monitor Tags website, Platform Admin and Club Admin dashboards using the attached Summit Tag identity. Start by inspecting the existing templates, shared theme, navigation, forms and tables. Show me the proposed homepage and a representative club dashboard before applying the design across the site.

Keep existing routes, copy, login, forms, permissions, tenant boundaries, API calls, imports and billing logic intact. Keep the sample permit and its QR code functional. Work in development only. Do not deploy or access production data.

## Visual direction

- Use the full name Trail Monitor Tags. Replace the orange brand mark with Logos/Horizontal-Dark.svg on dark headers and Logos/Horizontal-Light.svg on light surfaces. These include the name. Use Symbol-Light.svg or Symbol-Dark.svg in compact navigation. Preserve the transparent ridge and hole. Give the logo an accessible name.
- On the homepage, retain the left-aligned permit headline, the sample permit on the right and the three steps underneath. Use a Forest hero, an ivory headline, a mint Login button with Night text and a white outlined “See how it works” link. Stack the text above the permit on narrow screens. Keep orange available for expired permits.
- In the dashboards, keep club context visible. Use a compact forest navigation area, clear page titles and readable data tables. Put primary actions beside the relevant heading. Keep filters, sorting, pagination, validation and empty states visible. Preserve distinctions between platform and club roles.
- Map Trail-Monitor-Tags.css variables into the existing theme. The CSS defines tokens only. Use data-tmt-theme on the themed container for light, dark or system colours. Use Forest #06452D on Ivory #FFFCF3, white cards and Night #06291F body text. In dark mode use Night backgrounds, Pine #103D30 cards, Ivory text and Mint #86EDA4 actions with Night labels.
- Use Arial with system sans-serif fallback. Use bold 32/38 px page titles, bold 20/26 px section headings, regular 16/24 px body text and 14/20 px supporting text. Use an 8 px spacing grid, 16 px card corners, 12 px button corners and controls at least 48 px tall.
- Pair permit status colours with icons and labels. Use green for Valid, orange for Expired, red for Revoked, grey for Unable to verify and yellow for Invalid QR. Preserve the backend's actual status meanings.

## Review

Verify keyboard focus, contrast, text enlargement and mobile layouts in both themes. Check the homepage, login, club selector, rider list, upload form and scanner management wherever present using test data. Run the project's existing checks. Return before-and-after screenshots, changed files and any untested flows.
