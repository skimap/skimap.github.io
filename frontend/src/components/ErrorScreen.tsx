import {Component, type ReactNode} from 'react'
import {useLang} from '../i18n'
import {reportOops} from '../oops'

function Sorry() {
    const {t} = useLang();
    return (
        <div role="alert" className="h-full w-full flex flex-col gap-3 items-center justify-center px-6 text-center text-body text-ink">
            <h1 className="m-0 text-title font-bold">{t('oops.title')}</h1>
            <p className="m-0">{t('oops.text')}</p>
            <button type="button" onClick={() => window.location.reload()}
                    className="min-h-[44px] px-5 rounded-full bg-accent text-on-accent font-semibold border-none cursor-pointer">{t('oops.reload')}</button>
        </div>
    );
}

/** Without this a mistake while drawing leaves an empty page. Now it leaves a sentence and a button. */
export default class ErrorScreen extends Component<{children: ReactNode}, {failed: boolean}> {
    state = {failed: false};
    static getDerivedStateFromError() { return {failed: true}; }
    componentDidCatch(error: unknown) { reportOops(error); }
    render() { return this.state.failed ? <Sorry/> : this.props.children; }
}
