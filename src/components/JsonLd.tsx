import React from "react";
import {
  buildSchemaGraph,
  type ArticleSchemaInput,
  type BreadcrumbItem,
  type DocsSchemaInput,
  type FaqSchemaItem,
  type HowToStepItem,
  type SchemaGraphOptions,
  type WebPageSchemaInput,
} from "@/lib/schema";

export type {
  BreadcrumbItem,
  FaqSchemaItem,
  HowToStepItem,
  ArticleSchemaInput,
  DocsSchemaInput,
  WebPageSchemaInput,
};

export type JsonLdProps = SchemaGraphOptions;

export function JsonLd(props: JsonLdProps) {
  const schemaObject = buildSchemaGraph(props);

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(schemaObject).replace(/</g, "\\u003c"),
      }}
    />
  );
}
