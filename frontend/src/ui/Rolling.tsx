import {useLayoutEffect, useRef, useState} from 'react'
import {moves} from './sheetStage'
import {FADE_MS} from './spring'

/** A line of words and numbers. When it changes, what is new in it rolls up from below and pushes the old out. */
export function Rolling({text}: {text: string}) {
    const [now, setNow] = useState(text);
    const [was, setWas] = useState<string | null>(null);
    if (now !== text) {
        setNow(text);
        setWas(moves() ? now : null);
    }
    if (was === null) return <>{text}</>;
    const old = was.split(' ');
    return <Changed key={`${was} ${text}`} old={old} text={text} onDone={() => setWas(null)}/>;
}

function Changed({old, text, onDone}: {old: string[]; text: string; onDone: () => void}) {
    const line = useRef<HTMLSpanElement>(null);
    const done = useRef(onDone);
    done.current = onDone;
    useLayoutEffect(() => {
        const o = {duration: FADE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'both'} as const;
        const anims = Array.from(line.current!.querySelectorAll<HTMLElement>('.rolls')).flatMap(el => [
            el.firstElementChild!.animate([{transform: 'translateY(90%)', opacity: 0}, {transform: 'none', opacity: 1}], o),
            // The old word is only painted: whoever reads the line gets the new one.
            el.animate([{transform: 'none', opacity: 1}, {transform: 'translateY(-90%)', opacity: 0}], {...o, pseudoElement: '::before'}),
        ]);
        if (anims.length) anims[0].onfinish = () => done.current(); else done.current();
        return () => anims.forEach(a => { a.onfinish = null; a.cancel(); });
    }, []);
    return <span ref={line}>{text.split(' ').map((word, i) => <span key={i}>{i > 0 && ' '}{word === old[i] ? word
        : <span className="rolls" data-old={old[i] ?? ''}><span className="inline-block">{word}</span></span>}</span>)}</span>;
}
