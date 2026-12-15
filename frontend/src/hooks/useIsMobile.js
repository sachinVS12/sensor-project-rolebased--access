import useBreakpoint from './useBreakpoint';

// true on phones (screen narrower than 768 px). Follows window resizes / rotation.
export default function useIsMobile() {
    return useBreakpoint() === 'phone';
}
