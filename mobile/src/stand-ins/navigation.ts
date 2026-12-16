// Stands in for next/navigation in the app (vite.config.ts): the two things the shared screens ask of it.
import { navigate, refresh } from "../router";

// one object for good: the screens list it among what their effects depend on
const router = { push: navigate, refresh };

export const useRouter = () => router;
