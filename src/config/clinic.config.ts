import clinicLogo from "../assets/ClinicLogo.jpeg";

export type ClinicType = "western" | "ayurveda" | "other";

export interface ClinicConfig {
    clinicName: string;
    clinicType: ClinicType;

    branding: {
        logoUrl?: string;
        primaryColor: string;
        secondaryColor: string;
        sidebarColor: string;
        backgroundColor: string;
        tagline: string;
    };

    terminology: {
        patient: string;
        practitioner: string;
        consultation: string;
        service: string;
    };

    locale: {
        currency: string;
        timezone: string;
        dateFormat: string;
    };

    modules: {
        patients: boolean;
        doctors: boolean;
        appointments: boolean;
        consultations: boolean;
        billing: boolean;
        pharmacy: boolean;
        laboratory: boolean;
        inventory: boolean;
    };
}

export const clinicConfig: ClinicConfig = {
    clinicName: "Cap Clinic",
    clinicType: "western",

    branding: {
        logoUrl: clinicLogo,
        primaryColor: "#1677FF",
        secondaryColor: "#E6F4FF",
        sidebarColor: "#102A43",
        backgroundColor: "#F5F7FB",
        tagline: "Healthcare Management Simplified",
    },

    terminology: {
        patient: "Patient",
        practitioner: "Doctor",
        consultation: "Consultation",
        service: "Service",
    },

    locale: {
        currency: "LKR",
        timezone: "Asia/Colombo",
        dateFormat: "DD/MM/YYYY",
    },

    modules: {
        patients: true,
        doctors: true,
        appointments: true,
        consultations: true,
        billing: true,
        pharmacy: false,
        laboratory: false,
        inventory: false,
    },
};
