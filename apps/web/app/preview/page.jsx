import { notFound } from "next/navigation";
import Sample from "./sample";
export default function Preview() {
    if (process.env.NODE_ENV !== "development")
        notFound();
    return <Sample />;
}
