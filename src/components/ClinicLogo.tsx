import { clinicConfig } from "../config/clinic.config";

export default function ClinicLogo({ className = "" }: { className?: string }) {
    const classes = `clinic-logo ${className}`.trim();
    const label = `${clinicConfig.clinicName} logo`;
    const logoUrl = clinicConfig.branding.logoUrl?.trim();

    return logoUrl
        ? <img className={classes} src={logoUrl} alt={label} />
        : <span className={classes} role="img" aria-label={label}>{Array.from(clinicConfig.clinicName.trim())[0]?.toUpperCase()}</span>;
}
