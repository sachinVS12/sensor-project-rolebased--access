import { useEffect, useState } from 'react';
import { BREAKPOINTS } from '../utils/layout';

// 'phone' (below 768 px) | 'tablet' (768 - 1023 px) | 'desktop' (1024 px and wider). Follows resizes and rotation.
// "Below" on purpose: Tailwind's max-[768px]:, max-[1024px]: variants mean "narrower than" (they compile to
// not all and (min-width: 768px)), so these queries use the same limit and the CSS and the JS always agree,
// also at exactly 768 px (an iPad held upright) and 1024 px (an iPad held sideways).
const below = (px) => `(max-width: ${px - 0.02}px)`;
const QUERIES = {
    phone: below(BREAKPOINTS.phone),
    tablet: below(BREAKPOINTS.tablet),
};

const read = () => (window.matchMedia(QUERIES.phone).matches ? 'phone' : window.matchMedia(QUERIES.tablet).matches ? 'tablet' : 'desktop');

export default function useBreakpoint() {
    const [bp, setBp] = useState(read);

    useEffect(() => {
        const mqs = Object.values(QUERIES).map((q) => window.matchMedia(q));
        const onChange = () => setBp(read());
        onChange();
        mqs.forEach((mq) => mq.addEventListener('change', onChange));
        return () => mqs.forEach((mq) => mq.removeEventListener('change', onChange));
    }, []);

    return bp;
}
