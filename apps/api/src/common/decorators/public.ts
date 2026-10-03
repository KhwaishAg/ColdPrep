import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'coldprep:public';

/**
 * Marks a route as reachable without a session.
 *
 * The guard is applied globally, so everything is protected by default and an
 * exception has to be written down. That is the right way round: forgetting to
 * add a guard is a silent hole, while forgetting to add `@Public()` is a 401
 * you notice immediately (NFR-007).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
