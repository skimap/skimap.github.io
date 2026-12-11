// Whether a route is being followed; a service worker update must not reload the page then.
let following = false;

export const setFollowing = (value: boolean): void => { following = value; };
export const isFollowing = (): boolean => following;
