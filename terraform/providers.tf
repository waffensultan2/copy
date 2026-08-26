terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 4.18.0"
    }
  }

  backend "s3" {
    bucket  = "ecv-eventpass-terraform-state"

    key     = "state/terraform.tfstate"

    region  = "ap-southeast-1"
    encrypt = true
  }

}

provider "aws" {
  region = "ap-southeast-1"
}
