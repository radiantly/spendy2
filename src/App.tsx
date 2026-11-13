import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { IconContext } from "react-icons";
import AuthProvider from "./auth/AuthProvider.tsx";
import Toasts from "./components/Toasts.tsx";
import { iconContext, routes } from "./routes.tsx";

const router = createBrowserRouter(routes);

function App() {
  return (
    <IconContext value={iconContext}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toasts />
      </AuthProvider>
    </IconContext>
  );
}

export default App;
