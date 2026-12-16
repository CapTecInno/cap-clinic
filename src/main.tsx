import React from "react";
import ReactDOM from "react-dom/client";
import { clinicConfig } from "./config/clinic.config";

import "antd/dist/antd.css";
import "./styles/index.css";

document.title = clinicConfig.clinicName;
const logoUrl = clinicConfig.branding.logoUrl?.trim();
if (logoUrl) {
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = logoUrl;
    document.head.appendChild(icon);
}

const root = ReactDOM.createRoot(
    document.getElementById("root") as HTMLElement
);

void import("./app/App")
    .then(({ default: App }) => {
        root.render(
            <React.StrictMode>
                <App />
            </React.StrictMode>
        );
    })
    .catch((error: unknown) => {
        console.error("Application failed to start:", error);

        const message =
            error instanceof Error ? error.message : String(error);

        root.render(
            <main
                role="alert"
                style={{
                    maxWidth: 720,
                    margin: "15vh auto",
                    padding: 24,
                    fontFamily: "system-ui, sans-serif",
                    color: "#1e293b",
                }}
            >
                <h1>Application failed to start</h1>
                <p>{message}</p>
            </main>
        );
    });