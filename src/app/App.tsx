import AppRouter from "./router";
import AppProviders from "./providers";

const App = () => {
    return (
        <AppProviders>
            <AppRouter />
        </AppProviders>
    );
};

export default App;