import {useEffect, useState} from 'react'

/** The window width in px, kept current as the window is resized. */
export function useViewportWidth(): number {
    const [width, setWidth] = useState(() => window.innerWidth);
    useEffect(() => {
        const on = () => setWidth(window.innerWidth);
        window.addEventListener('resize', on);
        return () => window.removeEventListener('resize', on);
    }, []);
    return width;
}
